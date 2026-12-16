import { beforeEach, describe, expect, it, mock } from 'bun:test';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ProjectSecretService } from '@/server/api/projects/domain/services/project-secret.service';
import { SecretShareService } from '@/server/api/projects/domain/services/secret-share.service';
import type { SecretVaultPort } from '@/server/api/shared/secrets/secret-vault.service';

const PROJECT = 'project-1';
const ACTOR = 'manager-1';

function makeVault(overrides: Partial<SecretVaultPort> = {}) {
  return {
    put: mock(async () => 'vault://project-1/secret-1/1'),
    get: mock(async () => 'super-secret-value'),
    delete: mock(async () => undefined),
    ...overrides,
  } as unknown as SecretVaultPort & { put: any; get: any; delete: any };
}

function makeMetadataRepo(record?: Record<string, unknown>) {
  const store = record ? { ...record } : null;
  return {
    _store: store,
    find: mock(async () => (store ? [store] : [])),
    existsBy: mock(async () => false),
    create: mock((input: Record<string, unknown>) => ({ ...input })),
    save: mock(async (input: Record<string, unknown>) => input),
    findOneBy: mock(async () => store),
  } as any;
}

function makeAuditRepo() {
  const saved: Array<Record<string, unknown>> = [];
  return {
    saved,
    create: mock((input: Record<string, unknown>) => ({ ...input })),
    save: mock(async (input: Record<string, unknown>) => {
      saved.push(input);
      return input;
    }),
  } as any;
}

function makeSecretService(vault: any, metadata: any, audit: any) {
  const connection: any = { options: { type: 'sqlite' } };
  const runner = { query: async () => undefined, isTransactionActive: false, transactionDepth: 0, release: async () => undefined };
  connection.driver = { databaseConnection: {} };
  connection.createQueryRunner = () => runner;
  const manager = { connection, getRepository: (entity: any) => (entity.name === 'ProjectSecretMetadataEntity' ? metadata : audit) };
  connection.transaction = (work: any) => work(manager);
  metadata.manager = { connection, transaction: connection.transaction };
  metadata.findOne = (options: any) => metadata.findOneBy(options.where);
  return new ProjectSecretService(vault, metadata, audit);
}

describe('ProjectSecretService', () => {
  let vault: ReturnType<typeof makeVault>;
  let audit: ReturnType<typeof makeAuditRepo>;

  beforeEach(() => {
    vault = makeVault();
    audit = makeAuditRepo();
  });

  it('create stores the plaintext in the vault and persists only the vaultRef (SEC-01)', async () => {
    const metadata = makeMetadataRepo();
    const service = makeSecretService(vault, metadata, audit);

    const result = await service.create(PROJECT, ACTOR, 'api_key', 'plaintext-value');

    expect(vault.put).toHaveBeenCalledWith(PROJECT, expect.any(String), 1, 'plaintext-value');
    const persisted = metadata.save.mock.calls[0][0];
    expect(persisted.vaultRef).toBe('vault://project-1/secret-1/1');
    expect(Object.values(persisted)).not.toContain('plaintext-value');
    expect(result.name).toBe('API_KEY');
    expect(result).not.toHaveProperty('vaultRef');
  });

  it('reveal returns the plaintext and writes a reveal audit event with actor, secret and timestamp (SEC-04)', async () => {
    const metadata = makeMetadataRepo({ id: 'secret-1', projectId: PROJECT, name: 'API_KEY', version: 3, status: 'active', vaultRef: 'vault://ref' });
    const service = makeSecretService(vault, metadata, audit);

    const revealed = await service.reveal(PROJECT, ACTOR, 'secret-1');

    expect(revealed.value).toBe('super-secret-value');
    expect(audit.saved).toHaveLength(1);
    expect(audit.saved[0]).toMatchObject({ projectId: PROJECT, actorUserId: ACTOR, action: 'secret.reveal', secretId: 'secret-1' });
    expect(audit.saved[0].createdAt).toBeInstanceOf(Date);
    expect(audit.save).toHaveBeenCalled();
  });

  it('revoke deletes the vault ref and marks the metadata revoked (SEC-02)', async () => {
    const metadata = makeMetadataRepo({ id: 'secret-1', projectId: PROJECT, name: 'API_KEY', version: 1, status: 'active', vaultRef: 'vault://ref' });
    const service = makeSecretService(vault, metadata, audit);

    await service.revoke(PROJECT, ACTOR, 'secret-1');

    const saved = metadata.save.mock.calls[0][0];
    expect(saved.status).toBe('revoked');
    expect(vault.delete).toHaveBeenCalledWith('vault://ref');
    expect(audit.saved[0]).toMatchObject({ action: 'secret.revoke', secretId: 'secret-1' });
  });

  it('reveal fails with a safe error and leaks no secret data when the vault is unavailable (SEC-14)', async () => {
    vault = makeVault({
      get: mock(async () => {
        throw new Error('vault://ref internal decryption failure');
      }) as any,
    });
    const metadata = makeMetadataRepo({ id: 'secret-1', projectId: PROJECT, name: 'API_KEY', version: 1, status: 'active', vaultRef: 'vault://ref' });
    const service = makeSecretService(vault, metadata, audit);

    await expect(service.reveal(PROJECT, ACTOR, 'secret-1')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.reveal(PROJECT, ACTOR, 'secret-1')).rejects.toThrow('Secret value is currently unavailable');
  });

  it('reveal throws NotFound (never plaintext) when the secret does not exist for the project (SEC-05)', async () => {
    const metadata = makeMetadataRepo();
    const service = makeSecretService(vault, metadata, audit);

    await expect(service.reveal(PROJECT, ACTOR, 'missing')).rejects.toBeInstanceOf(NotFoundException);
    expect(vault.get).not.toHaveBeenCalled();
    expect(audit.saved).toHaveLength(0);
  });

  it('download returns the value with its version and records a download audit event (SEC-12 support)', async () => {
    const metadata = makeMetadataRepo({ id: 'secret-1', projectId: PROJECT, name: 'API_KEY', version: 5, status: 'active', vaultRef: 'vault://ref' });
    const service = makeSecretService(vault, metadata, audit);

    const downloaded = await service.download(PROJECT, ACTOR, 'secret-1');

    expect(downloaded).toEqual({ value: 'super-secret-value', version: 5 });
    expect(audit.saved[0]).toMatchObject({ action: 'secret.download', secretId: 'secret-1' });
  });

  it('createScoped stores a user-scoped secret keyed on the user id (user scope)', async () => {
    const metadata = makeMetadataRepo();
    const service = makeSecretService(vault, metadata, audit);

    const result = await service.createScoped({ scope: 'user', ownerId: 'user-42' }, 'user-42', 'openai_key', 'sk-plaintext');

    expect(vault.put).toHaveBeenCalledWith('user-42', expect.any(String), 1, 'sk-plaintext');
    const persisted = metadata.save.mock.calls[0][0];
    expect(persisted.scope).toBe('user');
    expect(persisted.ownerId).toBe('user-42');
    expect(persisted.projectId).toBe('');
    expect(result.scope).toBe('user');
    expect(result).not.toHaveProperty('vaultRef');
  });

  it('revealScoped returns the value for a user-scoped secret and audits with scope=user', async () => {
    const metadata = makeMetadataRepo({
      id: 'secret-9',
      scope: 'user',
      ownerId: 'user-42',
      name: 'OPENAI_KEY',
      version: 1,
      status: 'active',
      vaultRef: 'vault://ref',
    });
    const service = makeSecretService(vault, metadata, audit);

    const revealed = await service.revealScoped({ scope: 'user', ownerId: 'user-42' }, 'user-42', 'secret-9');

    expect(revealed.value).toBe('super-secret-value');
    expect(audit.saved[0]).toMatchObject({ actorUserId: 'user-42', action: 'secret.reveal', secretId: 'secret-9' });
    expect((audit.saved[0].details as Record<string, unknown>).scope).toBe('user');
  });

  it('revealById reveals a secret regardless of scope (shared-secret path) and flags it shared in audit', async () => {
    const metadata = makeMetadataRepo({
      id: 'secret-9',
      scope: 'user',
      ownerId: 'owner-1',
      name: 'OPENAI_KEY',
      version: 2,
      status: 'active',
      vaultRef: 'vault://ref',
    });
    const service = makeSecretService(vault, metadata, audit);

    const revealed = await service.revealById('secret-9', 'grantee-7');

    expect(revealed.value).toBe('super-secret-value');
    expect(audit.saved[0]).toMatchObject({ actorUserId: 'grantee-7', action: 'secret.reveal', secretId: 'secret-9' });
    expect((audit.saved[0].details as Record<string, unknown>).shared).toBe(true);
  });

  it('createScoped stores a user_project secret keyed by user AND project (SEC-22)', async () => {
    const metadata = makeMetadataRepo();
    const service = makeSecretService(vault, metadata, audit);

    const result = await service.createScoped({ scope: 'user_project', ownerId: 'user-42', projectId: 'project-7' }, 'user-42', 'db_url', 'postgres://x');

    const persisted = metadata.save.mock.calls[0][0];
    expect(persisted.scope).toBe('user_project');
    expect(persisted.ownerId).toBe('user-42');
    expect(persisted.projectId).toBe('project-7');
    expect(result.scope).toBe('user_project');
    expect(result).not.toHaveProperty('vaultRef');
  });

  it('createScoped rejects a user_project secret without a project (SEC-29)', async () => {
    const metadata = makeMetadataRepo();
    const service = makeSecretService(vault, metadata, audit);

    await expect(service.createScoped({ scope: 'user_project', ownerId: 'user-42' }, 'user-42', 'db_url', 'v')).rejects.toThrow('A project is required');
    expect(metadata.save).not.toHaveBeenCalled();
  });

  it('listScoped filters user_project secrets by the (user, project) pair (SEC-22)', async () => {
    const metadata = makeMetadataRepo({
      id: 's1',
      scope: 'user_project',
      ownerId: 'user-42',
      projectId: 'project-7',
      name: 'DB_URL',
      version: 1,
      status: 'active',
      vaultRef: 'v',
    });
    const service = makeSecretService(vault, metadata, audit);

    await service.listScoped({ scope: 'user_project', ownerId: 'user-42', projectId: 'project-7' });

    expect(metadata.find).toHaveBeenCalledWith(expect.objectContaining({ where: { scope: 'user_project', ownerId: 'user-42', projectId: 'project-7' } }));
  });

  it('requireScoped keys reveal by (user, project) so a cross-user read finds nothing (SEC-23)', async () => {
    const metadata = makeMetadataRepo();
    metadata.findOneBy = mock(async (where: Record<string, unknown>) =>
      where.ownerId === 'owner-A' && where.projectId === 'project-7'
        ? { id: 's1', scope: 'user_project', ownerId: 'owner-A', projectId: 'project-7', name: 'DB_URL', version: 1, status: 'active', vaultRef: 'v' }
        : null,
    );
    const service = makeSecretService(vault, metadata, audit);

    await expect(service.revealScoped({ scope: 'user_project', ownerId: 'owner-A', projectId: 'project-7' }, 'owner-A', 's1')).resolves.toEqual({
      value: 'super-secret-value',
    });
    await expect(service.revealScoped({ scope: 'user_project', ownerId: 'owner-B', projectId: 'project-7' }, 'owner-B', 's1')).rejects.toThrow(
      'Secret not found',
    );
  });

  it('allows the same name for one user across two different projects (SEC-24)', async () => {
    const seen: Array<Record<string, unknown>> = [];
    const metadata = makeMetadataRepo();
    metadata.existsBy = mock(async () => false);
    metadata.save = mock(async (input: Record<string, unknown>) => {
      seen.push(input);
      return input;
    });
    const service = makeSecretService(vault, metadata, audit);

    await service.createScoped({ scope: 'user_project', ownerId: 'user-1', projectId: 'proj-A' }, 'user-1', 'API_KEY', 'a');
    await service.createScoped({ scope: 'user_project', ownerId: 'user-1', projectId: 'proj-B' }, 'user-1', 'API_KEY', 'b');

    expect(seen).toHaveLength(2);
    expect(seen[0].projectId).toBe('proj-A');
    expect(seen[1].projectId).toBe('proj-B');
  });
});

describe('SecretShareService', () => {
  const OWNER = 'owner-1';
  const GRANTEE = 'mate-2';
  const TENANT = 'tenant-1';
  const SECRET = 'us-1';

  function makeSharesRepo(seed: Array<Record<string, unknown>> = []) {
    const rows = [...seed];
    return {
      rows,
      findOneBy: mock(
        async (where: Record<string, unknown>) => rows.find((r) => r.secretId === where.secretId && r.granteeUserId === where.granteeUserId) ?? null,
      ),
      find: mock(async ({ where }: { where: Record<string, unknown> }) =>
        rows.filter((r) => (where.secretId ? r.secretId === where.secretId : r.granteeUserId === where.granteeUserId)),
      ),
      create: mock((input: Record<string, unknown>) => ({ ...input })),
      save: mock(async (input: Record<string, unknown>) => {
        rows.push(input);
        return input;
      }),
      delete: mock(async (where: Record<string, unknown>) => {
        const idx = rows.findIndex((r) => r.secretId === where.secretId && r.granteeUserId === where.granteeUserId);
        if (idx >= 0) rows.splice(idx, 1);
      }),
    } as any;
  }

  function makeSecrets(secret: Record<string, unknown> | null) {
    return {
      loadById: mock(async () => secret),
      revealById: mock(async () => ({ value: 'plaintext' })),
    } as any;
  }

  it('lets the owner share a user-scoped secret with a tenant member', async () => {
    const shares = makeSharesRepo();
    const secrets = makeSecrets({ id: SECRET, scope: 'user', ownerId: OWNER });
    const service = new SecretShareService(shares, secrets);

    const view = await service.share(TENANT, OWNER, SECRET, GRANTEE);

    expect(view.secretId).toBe(SECRET);
    expect(view.granteeUserId).toBe(GRANTEE);
    expect(shares.save).toHaveBeenCalled();
  });

  it('denies sharing a secret the caller does not own', async () => {
    const shares = makeSharesRepo();
    const secrets = makeSecrets({ id: SECRET, scope: 'user', ownerId: 'someone-else' });
    const service = new SecretShareService(shares, secrets);

    await expect(service.share(TENANT, OWNER, SECRET, GRANTEE)).rejects.toBeInstanceOf(ForbiddenException);
    expect(shares.save).not.toHaveBeenCalled();
  });

  it('throws NotFound when sharing a missing secret', async () => {
    const service = new SecretShareService(makeSharesRepo(), makeSecrets(null));
    await expect(service.share(TENANT, OWNER, SECRET, GRANTEE)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('reveals a shared secret for an authorized grantee via the audited path', async () => {
    const shares = makeSharesRepo([{ id: 'sh-1', secretId: SECRET, tenantId: TENANT, grantorUserId: OWNER, granteeUserId: GRANTEE }]);
    const secrets = makeSecrets({ id: SECRET, scope: 'user', ownerId: OWNER });
    const service = new SecretShareService(shares, secrets);

    const revealed = await service.revealShared(GRANTEE, SECRET);

    expect(revealed.value).toBe('plaintext');
    expect(secrets.revealById).toHaveBeenCalledWith(SECRET, GRANTEE);
  });

  it('denies reveal when no share grant exists', async () => {
    const service = new SecretShareService(makeSharesRepo(), makeSecrets({ id: SECRET, scope: 'user', ownerId: OWNER }));
    await expect(service.revealShared(GRANTEE, SECRET)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('removes access after unshare', async () => {
    const shares = makeSharesRepo([{ id: 'sh-1', secretId: SECRET, tenantId: TENANT, grantorUserId: OWNER, granteeUserId: GRANTEE }]);
    const secrets = makeSecrets({ id: SECRET, scope: 'user', ownerId: OWNER });
    const service = new SecretShareService(shares, secrets);

    await service.unshare(OWNER, SECRET, GRANTEE);

    await expect(service.revealShared(GRANTEE, SECRET)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
