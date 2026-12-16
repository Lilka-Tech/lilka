import { afterAll, beforeAll, expect, it } from 'bun:test';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DataSource } from 'typeorm';
import { ProjectSecretMetadataEntity } from '@/server/api/projects/domain/entities/project-secret-metadata.entity';
import { SecretVaultJournalEntity } from '@/server/api/shared/secrets/entities/secret-vault-journal.entity';
import { EncryptedFileVault } from '@/server/api/shared/secrets/secret-vault.service';
import { SecretVaultJournalService } from '@/server/api/shared/secrets/secret-vault-journal.service';
import { CloudAuditEventEntity } from '@/server/apps/coding-agents/cloud/domain/entities/operations.entity';
import { SecretBindingEntity, SecretMetadataEntity } from '@/server/apps/coding-agents/cloud/domain/entities/secret-metadata.entity';
import { SecretManagementService } from '@/server/apps/coding-agents/cloud/domain/services/secret-management.service';
import { createPostgresDataSource, requireOrSkipPostgresDescribe, resolvePostgresUrl } from '../../../harnesses/postgres.harness';

const suite = requireOrSkipPostgresDescribe();
suite('PostgreSQL durable cloud vault reconciliation (isolated schema + encrypted files)', () => {
  let db: DataSource;
  let other: DataSource;
  let admin: DataSource;
  let root: string;
  let vault: EncryptedFileVault;
  let journal: SecretVaultJournalService;
  let service: SecretManagementService;
  const schema = `qa_vault_${randomUUID().replaceAll('-', '')}`;
  const entities = [SecretMetadataEntity, SecretBindingEntity, SecretVaultJournalEntity, CloudAuditEventEntity, ProjectSecretMetadataEntity];
  const tenant = randomUUID();
  const actor = randomUUID();
  const key = randomBytes(32);
  const open = (synchronize = false) =>
    new DataSource({
      type: 'postgres',
      url: resolvePostgresUrl()!,
      ssl: false,
      uuidExtension: 'pgcrypto',
      schema,
      extra: { options: `-c search_path=${schema}` },
      entities,
      synchronize,
    }).initialize();
  const services = (connection = db, storage = vault) => {
    const intents = new SecretVaultJournalService(storage, connection.getRepository(SecretVaultJournalEntity));
    return {
      intents,
      secrets: new SecretManagementService(
        storage,
        connection.getRepository(SecretMetadataEntity),
        connection.getRepository(SecretBindingEntity),
        connection.getRepository(CloudAuditEventEntity),
        intents,
      ),
    };
  };
  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'lilka-cloud-vault-journal-'));
    admin = await createPostgresDataSource();
    await admin.query(`CREATE SCHEMA ${schema}`);
    db = await open(true);
    other = await open();
    vault = new EncryptedFileVault(root, key);
    ({ intents: journal, secrets: service } = services());
  });
  afterAll(async () => {
    await other?.destroy();
    await db?.destroy();
    if (admin?.isInitialized) {
      await admin.query(`DROP SCHEMA ${schema} CASCADE`);
      await admin.destroy();
    }
    if (root) await rm(root, { recursive: true, force: true });
  });
  it('persists intent before writing and preserves active values across ambiguous commit acknowledgement', async () => {
    const originalPut = vault.put.bind(vault);
    let intentVisible = false;
    vault.put = async (t, id, version, value) => {
      intentVisible = await other.getRepository(SecretVaultJournalEntity).existsBy({ vaultRef: vault.referenceFor(t, id, version), state: 'reserved' });
      return originalPut(t, id, version, value);
    };
    const transaction = db.manager.transaction.bind(db.manager);
    let ambiguous = true;
    db.manager.transaction = (async (...args: any[]) => {
      const result = await (transaction as any)(...args);
      if (ambiguous) {
        ambiguous = false;
        throw new Error('Synthetic ambiguous commit acknowledgement');
      }
      return result;
    }) as any;
    const name = `QA_${randomUUID().replaceAll('-', '')}`;
    try {
      await expect(service.create(tenant, actor, name, 'synthetic-committed')).rejects.toThrow('Synthetic ambiguous');
    } finally {
      db.manager.transaction = transaction as any;
      vault.put = originalPut;
    }
    expect(intentVisible).toBe(true);
    const stored = await db.getRepository(SecretMetadataEntity).findOneByOrFail({ tenantId: tenant, name: name.toUpperCase() });
    expect(await vault.get(stored.vaultRef)).toBe('synthetic-committed');
    const row = await db.getRepository(SecretVaultJournalEntity).findOneByOrFail({ vaultRef: stored.vaultRef });
    expect(await services(other).intents.reconcileOne(row.id)).toBe('protected');
    expect(await vault.get(stored.vaultRef)).toBe('synthetic-committed');
  });
  it('does not write vault bytes when reservation commit acknowledgement is ambiguous', async () => {
    const repository = db.getRepository(SecretVaultJournalEntity);
    const save = repository.save.bind(repository);
    const put = vault.put.bind(vault);
    let writes = 0;
    let ambiguous = true;
    repository.save = (async (...args: any[]) => {
      const saved = await (save as any)(...args);
      if (ambiguous) {
        ambiguous = false;
        throw new Error('Synthetic reservation acknowledgement lost');
      }
      return saved;
    }) as any;
    vault.put = async (...args) => {
      writes++;
      return put(...args);
    };
    try {
      await expect(service.create(tenant, actor, `QA_${randomUUID().replaceAll('-', '')}`, 'synthetic-never-written')).rejects.toThrow(
        'reservation acknowledgement lost',
      );
      expect(writes).toBe(0);
    } finally {
      repository.save = save as any;
      vault.put = put;
    }
    expect((await journal.reconcile()).failed).toBe(0);
  });

  it('reconciles a pre-promotion crash after reopening the encrypted vault and leaves unknown values untouched', async () => {
    const row = await journal.reserve(tenant, randomUUID());
    await vault.put(tenant, row.storageId!, 1, 'synthetic-orphan');
    const unknown = await vault.put(tenant, `managed_${randomUUID()}`, 1, 'synthetic-other-namespace');
    const restartedVault = new EncryptedFileVault(root, key);
    const restarted = services(other, restartedVault).intents;
    expect(await restarted.reconcileOne(row.id)).toBe('cleaned');
    await expect(restartedVault.get(row.vaultRef)).rejects.toThrow();
    expect(await restartedVault.get(unknown)).toBe('synthetic-other-namespace');
    expect((await other.getRepository(SecretVaultJournalEntity).findOneByOrFail({ id: row.id })).state).toBe('retired');
  });
  it('retains tombstones to clean a late filesystem write and fences late promotion', async () => {
    const row = await journal.reserve(tenant, randomUUID());
    await journal.reconcileOne(row.id);
    await vault.put(tenant, row.storageId!, 1, 'synthetic-late-write');
    await expect(db.manager.transaction((manager) => journal.write(manager, row, 'synthetic-forbidden'))).rejects.toThrow('no longer writable');
    expect(await services(other).intents.reconcileOne(row.id)).toBe('cleaned');
    await expect(vault.get(row.vaultRef)).rejects.toThrow();
  });
  it('protects references active in a foreign tenant or the managed project store', async () => {
    const foreignRow = await journal.reserve(tenant, randomUUID());
    await vault.put(tenant, foreignRow.storageId!, 1, 'synthetic-foreign-reference');
    await db
      .getRepository(SecretMetadataEntity)
      .save({ tenantId: randomUUID(), name: `QA_${randomUUID()}`, vaultRef: foreignRow.vaultRef, version: 1, status: 'active' });
    expect(await journal.reconcileOne(foreignRow.id)).toBe('protected');
    const managedRow = await journal.reserve(tenant, randomUUID());
    await vault.put(tenant, managedRow.storageId!, 1, 'synthetic-managed-reference');
    await db
      .getRepository(ProjectSecretMetadataEntity)
      .save({ scope: 'user', ownerId: randomUUID(), projectId: '', name: `QA_${randomUUID()}`, vaultRef: managedRow.vaultRef, status: 'active' });
    expect(await services(other).intents.reconcileOne(managedRow.id)).toBe('protected');
    expect(await vault.get(foreignRow.vaultRef)).toBe('synthetic-foreign-reference');
    expect(await vault.get(managedRow.vaultRef)).toBe('synthetic-managed-reference');
  });
  it('skips in-flight writers, then protects a successful promotion', async () => {
    let enter!: () => void;
    let release!: () => void;
    const entered = new Promise<void>((r) => (enter = r));
    const gate = new Promise<void>((r) => (release = r));
    const put = vault.put.bind(vault);
    let ref = '';
    vault.put = async (t, id, v, value) => {
      ref = vault.referenceFor(t, id, v);
      enter();
      await gate;
      return put(t, id, v, value);
    };
    const creating = service.create(tenant, actor, `QA_${randomUUID().replaceAll('-', '')}`, 'synthetic-in-flight');
    try {
      await entered;
      const row = await other.getRepository(SecretVaultJournalEntity).findOneByOrFail({ vaultRef: ref });
      expect(await services(other).intents.reconcileOne(row.id)).toBeNull();
      release();
      const created = await creating;
      expect(created.status).toBe('active');
      expect(await vault.get(ref)).toBe('synthetic-in-flight');
    } finally {
      release();
      vault.put = put;
      await creating.catch(() => undefined);
    }
  });
  it('persists failed cleanup and retries from a fresh service without leaking references through status', async () => {
    const row = await journal.reserve(tenant, randomUUID());
    await vault.put(tenant, row.storageId!, 1, 'synthetic-cleanup-retry');
    const remove = vault.delete.bind(vault);
    vault.delete = async () => {
      throw new Error('Synthetic unavailable vault');
    };
    try {
      expect(await journal.reconcileOne(row.id)).toBe('failed');
    } finally {
      vault.delete = remove;
    }
    expect((await db.getRepository(SecretVaultJournalEntity).findOneByOrFail({ id: row.id })).errorCode).toBe('VAULT_CLEANUP_UNAVAILABLE');
    expect(await services(other).intents.reconcileOne(row.id)).toBe('cleaned');
    const state = await journal.status(tenant);
    expect(JSON.stringify(state)).not.toContain(row.vaultRef);
    expect(JSON.stringify(state)).not.toContain(row.id);
  });
  it('holds active metadata read authority through decryption while rotation and reconciliation contend', async () => {
    const created = await service.create(tenant, actor, `QA_${randomUUID().replaceAll('-', '')}`, 'synthetic-before-rotate');
    const revision = randomUUID();
    await db.getRepository(SecretBindingEntity).save({ tenantId: tenant, deploymentRevisionId: revision, logicalName: 'MODEL', secretMetadataId: created.id });
    const initial = await db.getRepository(SecretMetadataEntity).findOneByOrFail({ id: created.id });
    let enter!: () => void;
    let release!: () => void;
    const entered = new Promise<void>((r) => (enter = r));
    const gate = new Promise<void>((r) => (release = r));
    const get = vault.get.bind(vault);
    vault.get = async (ref) => {
      if (ref === initial.vaultRef) {
        enter();
        await gate;
      }
      return get(ref);
    };
    const reading = service.resolveBindings(tenant, revision, ['MODEL']);
    let settled = false;
    try {
      await entered;
      const rotating = services(other)
        .secrets.rotate(tenant, actor, created.id, 'synthetic-after-rotate')
        .finally(() => {
          settled = true;
        });
      await new Promise((r) => setTimeout(r, 30));
      expect(settled).toBe(false);
      const row = await db.getRepository(SecretVaultJournalEntity).findOneByOrFail({ vaultRef: initial.vaultRef });
      expect(await journal.reconcileOne(row.id)).toBe('protected');
      release();
      expect(await reading).toEqual({ MODEL: 'synthetic-before-rotate' });
      expect((await rotating).version).toBe(2);
      expect(await service.resolveBindings(tenant, revision, ['MODEL'])).toEqual({ MODEL: 'synthetic-after-rotate' });
    } finally {
      release();
      vault.get = get;
      await reading.catch(() => undefined);
    }
  });
  it('fails closed on SQL authority failure before touching vault bytes', async () => {
    const row = await journal.reserve(tenant, randomUUID());
    await vault.put(tenant, row.storageId!, 1, 'synthetic-db-outage');
    const tx = other.manager.transaction.bind(other.manager);
    other.manager.transaction = (async () => {
      throw new Error('Synthetic DB outage');
    }) as any;
    try {
      await expect(services(other).intents.reconcileOne(row.id)).rejects.toThrow('Synthetic DB outage');
      expect(await vault.get(row.vaultRef)).toBe('synthetic-db-outage');
    } finally {
      other.manager.transaction = tx as any;
    }
  });
});
