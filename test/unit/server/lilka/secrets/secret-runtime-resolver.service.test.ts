import { describe, expect, it, mock } from 'bun:test';
import type { LinkVerificationService } from '@/server/lilka/secrets/domain/services/link-verification.service';
import { type SecretDirectoryPort, SecretRuntimeResolverService } from '@/server/lilka/secrets/domain/services/secret-runtime-resolver.service';

// Spec anchors:
// SEC-08 — o runtime recebe o valor do secret sem renderizá-lo na UI.
// SEC-09 — a injeção não grava o valor em log de execução.
// Precedence: project -> user -> shared.

const SECRET_VALUE = 'sk-super-secret-value';

function directory(overrides: Partial<SecretDirectoryPort> = {}): SecretDirectoryPort {
  return {
    findProjectSecretId: mock(async () => null),
    findUserSecretId: mock(async () => null),
    findSharedSecretId: mock(async () => null),
    findUserProjectSecretId: mock(async () => null),
    ...overrides,
  } as any;
}

function links(overrides: Partial<LinkVerificationService> = {}): LinkVerificationService {
  return {
    downloadAndCache: mock(async () => SECRET_VALUE),
    downloadAndCacheUserSecret: mock(async () => SECRET_VALUE),
    downloadAndCacheSharedSecret: mock(async () => SECRET_VALUE),
    downloadAndCacheUserProjectSecret: mock(async () => SECRET_VALUE),
    ...overrides,
  } as any;
}

function loggerSpy() {
  const calls: unknown[][] = [];
  const record =
    () =>
    (...args: unknown[]) => {
      calls.push(args);
    };
  return { calls, trace: mock(record()), debug: mock(record()), info: mock(record()), warn: mock(record()), error: mock(record()) } as any;
}

describe('SecretRuntimeResolverService', () => {
  it('injects a user-scoped secret value into the env for a ${NAME} reference (SEC-08)', async () => {
    const dir = directory({ findUserSecretId: mock(async () => 'us-1') as any });
    const link = links();
    const service = new SecretRuntimeResolverService(dir, link);

    const { env, unresolved } = await service.resolveEnv({ OPENAI_API_KEY: '${OPENAI_KEY}', PLAIN: 'literal' }, { userId: 'u1' });

    expect(link.downloadAndCacheUserSecret).toHaveBeenCalledWith('u1', 'us-1');
    expect(env.OPENAI_API_KEY).toBe(SECRET_VALUE);
    expect(env.PLAIN).toBe('literal'); // non-reference values pass through
    expect(unresolved).toEqual([]);
  });

  it('prefers a project-scoped secret over user/shared when a projectId is in context', async () => {
    const dir = directory({
      findProjectSecretId: mock(async () => 'ps-1') as any,
      findUserSecretId: mock(async () => 'us-1') as any,
    });
    const link = links();
    const service = new SecretRuntimeResolverService(dir, link);

    const { env } = await service.resolveEnv({ KEY: '${SHARED_NAME}' }, { userId: 'u1', projectId: 'p1' });

    expect(link.downloadAndCache).toHaveBeenCalledWith('p1', 'ps-1');
    expect(link.downloadAndCacheUserSecret).not.toHaveBeenCalled();
    expect(env.KEY).toBe(SECRET_VALUE);
  });

  it('falls back to a shared secret when neither project nor user own the name', async () => {
    const dir = directory({ findSharedSecretId: mock(async () => 'sh-1') as any });
    const link = links();
    const service = new SecretRuntimeResolverService(dir, link);

    const { env } = await service.resolveEnv({ KEY: '${TEAM_KEY}' }, { userId: 'u1' });

    expect(link.downloadAndCacheSharedSecret).toHaveBeenCalledWith('u1', 'sh-1');
    expect(env.KEY).toBe(SECRET_VALUE);
  });

  it('prefers a project secret over a user_project secret of the same name (SEC-27)', async () => {
    const dir = directory({
      findProjectSecretId: mock(async () => 'ps-1') as any,
      findUserProjectSecretId: mock(async () => 'up-1') as any,
    });
    const link = links();
    const service = new SecretRuntimeResolverService(dir, link);

    const { env } = await service.resolveEnv({ KEY: '${NAME}' }, { userId: 'u1', projectId: 'p1' });

    expect(link.downloadAndCache).toHaveBeenCalledWith('p1', 'ps-1');
    expect(link.downloadAndCacheUserProjectSecret).not.toHaveBeenCalled();
    expect(env.KEY).toBe(SECRET_VALUE);
  });

  it('prefers a user_project secret over a user global secret of the same name (SEC-27)', async () => {
    const dir = directory({
      findUserProjectSecretId: mock(async () => 'up-1') as any,
      findUserSecretId: mock(async () => 'us-1') as any,
    });
    const link = links();
    const service = new SecretRuntimeResolverService(dir, link);

    const { env } = await service.resolveEnv({ KEY: '${NAME}' }, { userId: 'u1', projectId: 'p1' });

    expect(link.downloadAndCacheUserProjectSecret).toHaveBeenCalledWith('u1', 'p1', 'up-1');
    expect(link.downloadAndCacheUserSecret).not.toHaveBeenCalled();
    expect(env.KEY).toBe(SECRET_VALUE);
  });

  it('never writes a user_project secret value to any logger call (SEC-28)', async () => {
    const dir = directory({ findUserProjectSecretId: mock(async () => 'up-1') as any });
    const logger = loggerSpy();
    const service = new SecretRuntimeResolverService(dir, links(), undefined, logger);

    const { env } = await service.resolveEnv({ DB: '${DB_URL}' }, { userId: 'u1', projectId: 'p1' });

    expect(env.DB).toBe(SECRET_VALUE);
    expect(JSON.stringify(logger.calls)).not.toContain(SECRET_VALUE);
  });

  it('leaves an unresolved reference intact and reports it', async () => {
    const service = new SecretRuntimeResolverService(directory(), links());

    const { env, unresolved } = await service.resolveEnv({ KEY: '${MISSING}' }, { userId: 'u1' });

    expect(env.KEY).toBe('${MISSING}');
    expect(unresolved).toEqual(['MISSING']);
  });

  it('never writes the secret value to any logger call during injection (SEC-09)', async () => {
    const dir = directory({ findUserSecretId: mock(async () => 'us-1') as any });
    const logger = loggerSpy();
    const service = new SecretRuntimeResolverService(dir, links(), undefined, logger);

    const { env } = await service.resolveEnv({ OPENAI_API_KEY: '${OPENAI_KEY}' }, { userId: 'u1' });

    expect(env.OPENAI_API_KEY).toBe(SECRET_VALUE);
    // The decrypted value must never appear in any argument passed to the logger.
    expect(JSON.stringify(logger.calls)).not.toContain(SECRET_VALUE);
  });
});
