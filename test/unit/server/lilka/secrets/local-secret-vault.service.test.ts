import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { LocalSecretVaultService } from '@/server/lilka/secrets/domain/services/local-secret-vault.service';
import { UserConfigFileService } from '@/server/lilka/user-settings/domain/services/user-config-file.service';

describe('LocalSecretVaultService (.agents/.env storage)', () => {
  let root: string;
  let workspaceDir: string;
  let previousDataDir: string | undefined;
  let previousAgentsHome: string | undefined;

  const projectId = '00000000-0000-4000-8000-000000000101';
  const ownerPrincipal = '00000000-0000-4000-8000-000000000201';
  const otherPrincipal = '00000000-0000-4000-8000-000000000202';

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'lilka-local-secret-env-'));
    workspaceDir = join(root, 'workspace');
    await mkdir(workspaceDir, { recursive: true });
    previousDataDir = process.env.LILKA_DATA_DIR;
    previousAgentsHome = process.env.LILKA_AGENTS_HOME;
    process.env.LILKA_DATA_DIR = join(root, 'lilka-data');
    process.env.LILKA_AGENTS_HOME = join(root, 'user-agents');
  });

  afterEach(async () => {
    if (previousDataDir === undefined) delete process.env.LILKA_DATA_DIR;
    else process.env.LILKA_DATA_DIR = previousDataDir;
    if (previousAgentsHome === undefined) delete process.env.LILKA_AGENTS_HOME;
    else process.env.LILKA_AGENTS_HOME = previousAgentsHome;
    await rm(root, { recursive: true, force: true });
  });

  function createService(opts?: {
    localFolderPath?: string | null;
    ownerId?: string | null;
    legacyRows?: Array<{ id: string; cacheKey: string; name: string; value: string }>;
  }) {
    const projectRepo = {
      findOneBy: async ({ id }: { id: string }) =>
        id === projectId
          ? {
              id: projectId,
              localFolderPath: opts?.localFolderPath === undefined ? workspaceDir : opts.localFolderPath,
              ownerId: opts?.ownerId === undefined ? ownerPrincipal : opts.ownerId,
            }
          : null,
    };

    const legacyRows = [...(opts?.legacyRows ?? [])];
    const legacyVaultRepo = {
      find: async ({ where }: { where: { cacheKey: string } }) => legacyRows.filter((row) => row.cacheKey === where.cacheKey),
      delete: async ({ id }: { id: string }) => {
        const index = legacyRows.findIndex((row) => row.id === id);
        if (index >= 0) legacyRows.splice(index, 1);
      },
    };

    const cache = {
      read: async (cacheKey: string, secretId: string) => legacyRows.find((row) => row.cacheKey === cacheKey && row.id === secretId)?.value ?? null,
      evict: async () => undefined,
    };

    const getUserSettings = {
      execute: async () => ({ id: ownerPrincipal, activeAccountId: null }),
    };

    return {
      service: new LocalSecretVaultService(
        cache as never,
        legacyVaultRepo as never,
        getUserSettings as never,
        projectRepo as never,
        new UserConfigFileService(),
      ),
      legacyRows,
    };
  }

  it('writes secrets to <project>/.agents/.env with 0600 permissions, updates .env.example without values, and ignores .env in .agents/.gitignore', async () => {
    const { service } = createService();

    const created = await service.createUserProjectSecret(ownerPrincipal, projectId, 'STRIPE_SECRET_KEY', 'sk_test_value_123');
    expect(created.name).toBe('STRIPE_SECRET_KEY');
    expect(created.id).toMatch(/^[0-9a-f-]{36}$/);

    const envPath = join(workspaceDir, '.agents', '.env');
    const examplePath = join(workspaceDir, '.agents', '.env.example');
    const gitignorePath = join(workspaceDir, '.agents', '.gitignore');

    const envContent = await readFile(envPath, 'utf8');
    expect(envContent).toContain('STRIPE_SECRET_KEY=sk_test_value_123');

    const envStat = await stat(envPath);
    expect(envStat.mode & 0o777).toBe(0o600);

    const exampleContent = await readFile(examplePath, 'utf8');
    expect(exampleContent).toContain('STRIPE_SECRET_KEY=');
    expect(exampleContent).not.toContain('sk_test_value_123');

    const gitignoreContent = await readFile(gitignorePath, 'utf8');
    expect(gitignoreContent).toContain('.env');

    expect(await service.resolveUserProjectByName(ownerPrincipal, projectId, 'STRIPE_SECRET_KEY')).toBe('sk_test_value_123');
    expect(await service.revealUserProjectSecret(ownerPrincipal, projectId, created.id)).toBe('sk_test_value_123');

    await expect(service.createUserProjectSecret(ownerPrincipal, projectId, 'STRIPE_SECRET_KEY', 'dup')).rejects.toBeInstanceOf(ConflictException);
  });

  it('supports batch upserts, preserves comments, round-trips quoted/multiline values, and revokes cleanly', async () => {
    const { service } = createService();
    const envPath = join(workspaceDir, '.agents', '.env');
    await mkdir(join(workspaceDir, '.agents'), { recursive: true });
    await writeFile(envPath, '# Existing project secrets\nEXISTING_KEY=keep-me\n', { mode: 0o600 });

    const multiline = 'line1\nline2 "quoted"';
    const saved = await service.upsertUserProjectSecrets(ownerPrincipal, projectId, {
      API_KEY: 'value with spaces',
      PRIVATE_PEM: multiline,
    });
    expect(saved.map((item) => item.name)).toEqual(['API_KEY', 'PRIVATE_PEM']);

    const raw = await readFile(envPath, 'utf8');
    expect(raw).toContain('# Existing project secrets');
    expect(raw).toContain('EXISTING_KEY=keep-me');

    expect(await service.resolveUserProjectByName(ownerPrincipal, projectId, 'API_KEY')).toBe('value with spaces');
    expect(await service.resolveUserProjectByName(ownerPrincipal, projectId, 'PRIVATE_PEM')).toBe(multiline);

    const apiMeta = saved.find((item) => item.name === 'API_KEY')!;
    await service.revokeUserProjectSecret(ownerPrincipal, projectId, apiMeta.id);
    expect(await service.resolveUserProjectByName(ownerPrincipal, projectId, 'API_KEY')).toBeNull();
    await expect(service.revealUserProjectSecret(ownerPrincipal, projectId, apiMeta.id)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('isolates non-owner principals from the project owner .agents/.env', async () => {
    const { service } = createService();
    const ownerSecret = await service.createUserProjectSecret(ownerPrincipal, projectId, 'OWNER_ONLY', 'owner-secret');

    expect(await service.listUserProjectSecrets(otherPrincipal, projectId)).toEqual([]);
    await expect(service.revealUserProjectSecret(otherPrincipal, projectId, ownerSecret.id)).rejects.toBeInstanceOf(NotFoundException);

    const otherSecret = await service.createUserProjectSecret(otherPrincipal, projectId, 'OTHER_ONLY', 'other-secret');
    expect(await service.revealUserProjectSecret(otherPrincipal, projectId, otherSecret.id)).toBe('other-secret');
    expect(await service.resolveUserProjectByName(ownerPrincipal, projectId, 'OTHER_ONLY')).toBeNull();
  });

  it('lazily migrates legacy SQLite vault entries into .agents/.env without overwriting existing .env keys', async () => {
    const envPath = join(workspaceDir, '.agents', '.env');
    await mkdir(join(workspaceDir, '.agents'), { recursive: true });
    await writeFile(envPath, 'SHARED_KEY=from-env-file\n', { mode: 0o600 });

    const { service, legacyRows } = createService({
      legacyRows: [
        { id: '00000000-0000-4000-8000-000000000901', cacheKey: `userproject:${ownerPrincipal}:${projectId}`, name: 'LEGACY_KEY', value: 'migrated-value' },
        { id: '00000000-0000-4000-8000-000000000902', cacheKey: `userproject:${ownerPrincipal}:${projectId}`, name: 'SHARED_KEY', value: 'old-sqlite-value' },
      ],
    });

    const listed = await service.listUserProjectSecrets(ownerPrincipal, projectId);
    expect(listed.map((item) => item.name)).toEqual(['LEGACY_KEY', 'SHARED_KEY']);
    expect(await service.resolveUserProjectByName(ownerPrincipal, projectId, 'LEGACY_KEY')).toBe('migrated-value');
    expect(await service.resolveUserProjectByName(ownerPrincipal, projectId, 'SHARED_KEY')).toBe('from-env-file');
    expect(legacyRows).toHaveLength(0);
  });

  it('manages user-scoped secrets in ~/.agents/.env via UserConfigFileService', async () => {
    const { service } = createService();
    const saved = await service.upsertUserEnvSecrets({ GLOBAL_TOKEN: 'tok_user_1' });
    expect(saved).toEqual(['GLOBAL_TOKEN']);
    expect(await service.listUserEnvSecretNames()).toContain('GLOBAL_TOKEN');
    expect(await service.resolveUserEnvByName('GLOBAL_TOKEN')).toBe('tok_user_1');
  });
});
