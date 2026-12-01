import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DataSource } from 'typeorm';
import { SecretVaultJournalEntity } from '@/server/api/cloud/domain/entities/secret-vault-journal.entity';
import { EncryptedFileVault } from '@/server/api/cloud/domain/services/secret-vault.service';
import { SecretVaultJournalService } from '@/server/api/cloud/domain/services/secret-vault-journal.service';
import { ManagedProjectSecrets1730000002700 } from '@/server/api/database/migrations/1730000002700-ManagedProjectSecrets';
import { ProjectSecretAuditEventEntity } from '@/server/api/projects/domain/entities/project-secret-audit-event.entity';
import { ProjectSecretMetadataEntity } from '@/server/api/projects/domain/entities/project-secret-metadata.entity';
import { ProjectSecretService } from '@/server/api/projects/domain/services/project-secret.service';

const suite = process.env.DATABASE_URL ? describe : describe.skip;
suite('managed secrets on migrated PostgreSQL and encrypted disk', () => {
  let db: DataSource, root: string, vault: EncryptedFileVault, journal: SecretVaultJournalService, service: ProjectSecretService;
  const key = randomBytes(32),
    tenant = randomUUID(),
    otherTenant = randomUUID(),
    owner = randomUUID(),
    actor = randomUUID(),
    badActor = randomUUID();
  const ids: string[] = [];
  const trigger = `qa_managed_audit_${randomUUID().replaceAll('-', '')}`;
  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'lilka-managed-pg-'));
    db = await new DataSource({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      ssl: false,
      entities: [ProjectSecretMetadataEntity, ProjectSecretAuditEventEntity, SecretVaultJournalEntity],
    }).initialize();
    const runner = db.createQueryRunner();
    try {
      await new ManagedProjectSecrets1730000002700().up(runner);
    } finally {
      await runner.release();
    }
    vault = new EncryptedFileVault(root, key);
    journal = new SecretVaultJournalService(vault, db.getRepository(SecretVaultJournalEntity));
    service = new ProjectSecretService(vault, db.getRepository(ProjectSecretMetadataEntity), db.getRepository(ProjectSecretAuditEventEntity), journal);
    await db.query(
      `CREATE FUNCTION ${trigger}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."actorUserId" = '${badActor}' THEN RAISE EXCEPTION 'synthetic managed audit failure'; END IF; RETURN NEW; END $$`,
    );
    await db.query(`CREATE TRIGGER ${trigger} BEFORE INSERT ON api_project_secret_audit_event FOR EACH ROW EXECUTE FUNCTION ${trigger}()`);
  });
  afterAll(async () => {
    if (db?.isInitialized) {
      await db.query(`DROP TRIGGER IF EXISTS ${trigger} ON api_project_secret_audit_event`);
      await db.query(`DROP FUNCTION IF EXISTS ${trigger}()`);
      await db.query('DELETE FROM api_project_secret_audit_event WHERE "actorUserId" IN ($1,$2)', [actor, badActor]);
      await db.query('DELETE FROM api_project_secret_metadata WHERE "ownerId"=$1', [owner]);
      await db.query('DELETE FROM cloud_secret_vault_journal WHERE "tenantId" IN ($1,$2)', [tenant, otherTenant]);
      await db.destroy();
    }
    if (root) await rm(root, { recursive: true, force: true });
  });
  it('creates across scopes, lists metadata only, audits explicit reveal and survives additive migration rerun', async () => {
    for (const scope of ['project', 'user', 'user_project'] as const) {
      const context = { scope, ownerId: owner, ...(scope === 'user_project' ? { projectId: randomUUID() } : {}) };
      const row = await service.createScoped(context, actor, 'SAME_NAME', `synthetic-${scope}`, tenant);
      ids.push(row.id);
      expect(row).not.toHaveProperty('vaultRef');
      expect(await service.revealScoped(context, actor, row.id)).toEqual({ value: `synthetic-${scope}` });
      expect(JSON.stringify(await service.listScoped(context))).not.toContain('synthetic-');
    }
    const runner = db.createQueryRunner();
    try {
      const migration = new ManagedProjectSecrets1730000002700();
      await migration.up(runner);
      await migration.down();
    } finally {
      await runner.release();
    }
    expect(await db.getRepository(ProjectSecretMetadataEntity).countBy({ ownerId: owner })).toBe(3);
    const reopened = new EncryptedFileVault(root, key);
    const row = await db.getRepository(ProjectSecretMetadataEntity).findOneByOrFail({ id: ids[0] });
    expect(await reopened.get(row.vaultRef)).toBe('synthetic-project');
  });
  it('rolls back metadata with failed audit and reconciles the reserved bytes', async () => {
    await expect(service.createScoped({ scope: 'user', ownerId: owner }, badActor, 'AUDIT_FAIL', 'synthetic-audit-fail', tenant)).rejects.toThrow(
      'synthetic managed audit failure',
    );
    expect(await db.getRepository(ProjectSecretMetadataEntity).existsBy({ ownerId: owner, name: 'AUDIT_FAIL' })).toBe(false);
    const candidates = await db.getRepository(SecretVaultJournalEntity).findBy({ tenantId: tenant });
    const orphan = candidates.find((row) => row.state === 'retired');
    expect(orphan).toBeTruthy();
    await expect(vault.get(orphan!.vaultRef)).rejects.toThrow();
  });
  it('protects a committed value when the COMMIT acknowledgement is lost', async () => {
    const manager = db.getRepository(ProjectSecretMetadataEntity).manager;
    const real = manager.transaction.bind(manager);
    const original = manager.transaction;
    manager.transaction = (async (work: any) => {
      const result = await real(work);
      throw new Error('synthetic lost commit acknowledgement');
    }) as any;
    try {
      await expect(service.createScoped({ scope: 'user', ownerId: owner }, actor, 'ACK_LOST', 'synthetic-ack', tenant)).rejects.toThrow('lost commit');
    } finally {
      manager.transaction = original;
    }
    const row = await db.getRepository(ProjectSecretMetadataEntity).findOneByOrFail({ ownerId: owner, name: 'ACK_LOST' });
    ids.push(row.id);
    expect(await vault.get(row.vaultRef)).toBe('synthetic-ack');
    const candidate = await db.getRepository(SecretVaultJournalEntity).findOneByOrFail({ vaultRef: row.vaultRef });
    expect(await journal.reconcileOne(candidate.id)).toBe('protected');
    expect(await service.revealScoped({ scope: 'user', ownerId: owner }, actor, row.id)).toEqual({ value: 'synthetic-ack' });
  });
  it('failed revoke audit preserves the active credential and personal secrets revoke across tenant selection', async () => {
    const id = ids[1];
    await expect(service.revokeScoped({ scope: 'user', ownerId: owner }, badActor, id, tenant)).rejects.toThrow('synthetic managed audit failure');
    expect((await db.getRepository(ProjectSecretMetadataEntity).findOneByOrFail({ id })).status).toBe('active');
    expect(await service.revealScoped({ scope: 'user', ownerId: owner }, actor, id)).toEqual({ value: 'synthetic-user' });
    await service.revokeScoped({ scope: 'user', ownerId: owner }, actor, id, otherTenant);
    await expect(service.revealScoped({ scope: 'user', ownerId: owner }, actor, id)).rejects.toThrow('not active');
  });
  it('holds the metadata read lock until decrypt finishes, then allows revoke', async () => {
    const context = { scope: 'user' as const, ownerId: owner };
    const row = await service.createScoped(context, actor, 'READ_REVOKE', 'synthetic-read-lock', tenant);
    ids.push(row.id);
    let entered!: () => void, release!: () => void;
    const enteredPromise = new Promise<void>((r) => (entered = r)),
      gate = new Promise<void>((r) => (release = r));
    const get = vault.get.bind(vault);
    vault.get = async (ref: string) => {
      entered();
      await gate;
      return get(ref);
    };
    const reading = service.revealScoped(context, actor, row.id);
    await enteredPromise;
    let revoked = false;
    const revoking = service.revokeScoped(context, actor, row.id, tenant).then(() => {
      revoked = true;
    });
    try {
      await new Promise((r) => setTimeout(r, 100));
      expect(revoked).toBe(false);
    } finally {
      release();
    }
    expect(await reading).toEqual({ value: 'synthetic-read-lock' });
    await revoking;
    vault.get = get;
    expect(revoked).toBe(true);
    await expect(service.revealScoped(context, actor, row.id)).rejects.toThrow('not active');
  });
  it('fails closed before vault writes when a PostgreSQL installation has no journal provider', async () => {
    const incomplete = new ProjectSecretService(vault, db.getRepository(ProjectSecretMetadataEntity), db.getRepository(ProjectSecretAuditEventEntity));
    let puts = 0;
    const put = vault.put.bind(vault);
    vault.put = async (...args: Parameters<typeof put>) => {
      puts++;
      return put(...args);
    };
    try {
      await expect(incomplete.createScoped({ scope: 'user', ownerId: owner }, actor, 'NO_JOURNAL', 'synthetic-no-journal', tenant)).rejects.toThrow(
        'journal is unavailable',
      );
      expect(puts).toBe(0);
    } finally {
      vault.put = put;
    }
  });
});
