import { beforeEach, describe, expect, it, mock } from 'bun:test';
import { NotFoundException } from '@nestjs/common';
import type { SecretVaultPort } from '@/server/api/cloud/domain/services/secret-vault.service';
import { ProjectSecretService } from '@/server/api/projects/domain/services/project-secret.service';

// Spec anchors:
// SEC-01 — Manager cria secret -> valor armazenado no vault cloud (fonte da verdade).
// SEC-02 — revogar remove do vault e marca metadata revoked.
// SEC-04 — revelar registra evento de auditoria com autor, secret e timestamp.
// SEC-05/SEC-14 — nunca vazar plaintext; leitura com vault indisponível falha sem expor dado.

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

describe('ProjectSecretService', () => {
  let vault: ReturnType<typeof makeVault>;
  let audit: ReturnType<typeof makeAuditRepo>;

  beforeEach(() => {
    vault = makeVault();
    audit = makeAuditRepo();
  });

  it('create stores the plaintext in the vault and persists only the vaultRef (SEC-01)', async () => {
    const metadata = makeMetadataRepo();
    const service = new ProjectSecretService(vault, metadata, audit);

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
    const service = new ProjectSecretService(vault, metadata, audit);

    const revealed = await service.reveal(PROJECT, ACTOR, 'secret-1');

    expect(revealed.value).toBe('super-secret-value');
    expect(audit.saved).toHaveLength(1);
    expect(audit.saved[0]).toMatchObject({ projectId: PROJECT, actorUserId: ACTOR, action: 'secret.reveal', secretId: 'secret-1' });
    // SEC-04: the audit event carries a timestamp in addition to actor/secret/action.
    expect(audit.saved[0].createdAt).toBeInstanceOf(Date);
    expect(audit.save).toHaveBeenCalled();
  });

  it('revoke deletes the vault ref and marks the metadata revoked (SEC-02)', async () => {
    const metadata = makeMetadataRepo({ id: 'secret-1', projectId: PROJECT, name: 'API_KEY', version: 1, status: 'active', vaultRef: 'vault://ref' });
    const service = new ProjectSecretService(vault, metadata, audit);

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
    const service = new ProjectSecretService(vault, metadata, audit);

    await expect(service.reveal(PROJECT, ACTOR, 'secret-1')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.reveal(PROJECT, ACTOR, 'secret-1')).rejects.toThrow('Secret value is currently unavailable');
  });

  it('reveal throws NotFound (never plaintext) when the secret does not exist for the project (SEC-05)', async () => {
    const metadata = makeMetadataRepo(); // findOneBy -> null
    const service = new ProjectSecretService(vault, metadata, audit);

    await expect(service.reveal(PROJECT, ACTOR, 'missing')).rejects.toBeInstanceOf(NotFoundException);
    expect(vault.get).not.toHaveBeenCalled();
    expect(audit.saved).toHaveLength(0);
  });

  it('download returns the value with its version and records a download audit event (SEC-12 support)', async () => {
    const metadata = makeMetadataRepo({ id: 'secret-1', projectId: PROJECT, name: 'API_KEY', version: 5, status: 'active', vaultRef: 'vault://ref' });
    const service = new ProjectSecretService(vault, metadata, audit);

    const downloaded = await service.download(PROJECT, ACTOR, 'secret-1');

    expect(downloaded).toEqual({ value: 'super-secret-value', version: 5 });
    expect(audit.saved[0]).toMatchObject({ action: 'secret.download', secretId: 'secret-1' });
  });
});
