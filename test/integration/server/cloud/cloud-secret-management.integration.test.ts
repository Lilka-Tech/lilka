import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { SecretVaultJournalEntity } from '@/server/api/shared/secrets/entities/secret-vault-journal.entity';
import { SecretVaultJournalService } from '@/server/api/shared/secrets/secret-vault-journal.service';
import { CloudAuditEventEntity } from '@/server/apps/coding-agents/cloud/domain/entities/operations.entity';
import { SecretBindingEntity, SecretMetadataEntity } from '@/server/apps/coding-agents/cloud/domain/entities/secret-metadata.entity';
import { SecretManagementService } from '@/server/apps/coding-agents/cloud/domain/services/secret-management.service';
import { SecretVaultPort } from '@/server/shared/ports/secret-vault.port';

class SyntheticVault extends SecretVaultPort {
  readonly values = new Map<string, string>();
  referenceFor(tenant: string, id: string, version: number) {
    return `synthetic://${tenant}/${id}/${version}`;
  }
  async put(tenant: string, id: string, version: number, value: string) {
    const ref = `synthetic://${tenant}/${id}/${version}`;
    this.values.set(ref, value);
    return ref;
  }
  async get(ref: string) {
    if (!this.values.has(ref)) throw new Error('Unavailable synthetic value');
    return this.values.get(ref)!;
  }
  async delete(ref: string) {
    this.values.delete(ref);
  }
}
const suite = process.env.DATABASE_URL ? describe : describe.skip;
suite('PostgreSQL tenant cloud secret management', () => {
  let db: DataSource;
  let service: SecretManagementService;
  const vault = new SyntheticVault();
  const tenant = randomUUID();
  const foreign = randomUUID();
  const actor = randomUUID();
  const failingActor = randomUUID();
  const deployment = randomUUID();
  const revision = randomUUID();
  const digest = `sha256:${randomUUID()}`;
  const trigger = `qa_secret_audit_${randomUUID().replaceAll('-', '')}`;
  beforeAll(async () => {
    db = await new DataSource({
      type: 'postgres',
      url: process.env.DATABASE_URL,
      ssl: false,
      entities: [SecretMetadataEntity, SecretBindingEntity, CloudAuditEventEntity, SecretVaultJournalEntity],
    }).initialize();
    for (const user of [actor, failingActor])
      await db.query(`INSERT INTO marketplace_user_entity (id, "auth0Id", "displayName", email) VALUES ($1,$2,'Synthetic Secret QA',$3)`, [
        user,
        `secret-qa-${user}`,
        `${user}@test.invalid`,
      ]);
    for (const id of [tenant, foreign])
      await db.query(`INSERT INTO api_tenant (id,slug,name,type,"personalOwnerId") VALUES ($1,$2,'Synthetic Secret QA','personal',$3)`, [
        id,
        `secret-qa-${id}`,
        id === tenant ? actor : failingActor,
      ]);
    await db.query(
      `INSERT INTO cloud_artifact (id,digest,"publisherId",manifest,snapshot,"validationReport",status) VALUES ($1,$2,$3,'{}','{}','{}','approved')`,
      [randomUUID(), digest, actor],
    );
    await db.query(`INSERT INTO cloud_deployment (id,"tenantId",name,status) VALUES ($1,$2,'Synthetic Secret QA','active')`, [deployment, tenant]);
    await db.query(
      `INSERT INTO cloud_deployment_revision (id,"deploymentId","tenantId",revision,"artifactDigest","targetKind",policy,bindings) VALUES ($1,$2,$3,1,$4,'agent','{}','{}')`,
      [revision, deployment, tenant, digest],
    );
    service = new SecretManagementService(
      vault,
      db.getRepository(SecretMetadataEntity),
      db.getRepository(SecretBindingEntity),
      db.getRepository(CloudAuditEventEntity),
      new SecretVaultJournalService(vault, db.getRepository(SecretVaultJournalEntity)),
    );
    await db.query(
      `CREATE FUNCTION ${trigger}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."actorId" = '${failingActor}' THEN RAISE EXCEPTION 'synthetic audit failure'; END IF; RETURN NEW; END $$`,
    );
    await db.query(`CREATE TRIGGER ${trigger} BEFORE INSERT ON cloud_audit_event FOR EACH ROW EXECUTE FUNCTION ${trigger}()`);
  });
  afterAll(async () => {
    if (!db?.isInitialized) return;
    await db.query(`DROP TRIGGER IF EXISTS ${trigger} ON cloud_audit_event`);
    await db.query(`DROP FUNCTION IF EXISTS ${trigger}()`);
    await db.getRepository(SecretVaultJournalEntity).delete({ tenantId: tenant });
    await db.getRepository(SecretBindingEntity).delete({ tenantId: tenant });
    await db.getRepository(SecretMetadataEntity).delete({ tenantId: tenant });
    await db.getRepository(CloudAuditEventEntity).delete({ tenantId: tenant });
    await db.query('DELETE FROM cloud_deployment_revision WHERE id=$1', [revision]);
    await db.query('DELETE FROM cloud_deployment WHERE id=$1', [deployment]);
    await db.query('DELETE FROM cloud_artifact WHERE digest=$1', [digest]);
    await db.query('DELETE FROM api_tenant WHERE id IN ($1,$2)', [tenant, foreign]);
    await db.query('DELETE FROM marketplace_user_entity WHERE id IN ($1,$2)', [actor, failingActor]);
    await db.destroy();
  });
  it('serializes concurrent rotations into distinct versions and redacts metadata', async () => {
    const created = await service.create(tenant, actor, `QA_${randomUUID().replaceAll('-', '')}`, 'synthetic-first');
    const results = await Promise.all([
      service.rotate(tenant, actor, created.id, 'synthetic-second'),
      service.rotate(tenant, actor, created.id, 'synthetic-third'),
    ]);
    expect(results.map((row) => row.version).sort()).toEqual([2, 3]);
    const current = await db.getRepository(SecretMetadataEntity).findOneByOrFail({ id: created.id });
    expect(current.version).toBe(3);
    expect(vault.values.has(current.vaultRef)).toBe(true);
    expect(JSON.stringify(await service.list(tenant))).not.toContain('vaultRef');
    expect(JSON.stringify(results)).not.toContain('synthetic-');
    const events = await db.getRepository(CloudAuditEventEntity).find({ where: { tenantId: tenant } });
    expect(JSON.stringify(events)).not.toContain('synthetic-');
  });
  it('rolls audit failure back and retains the previous vault version', async () => {
    const created = await service.create(tenant, actor, `QA_${randomUUID().replaceAll('-', '')}`, 'synthetic-existing');
    const before = await db.getRepository(SecretMetadataEntity).findOneByOrFail({ id: created.id });
    await expect(service.rotate(tenant, failingActor, created.id, 'synthetic-rejected')).rejects.toThrow('synthetic audit failure');
    const after = await db.getRepository(SecretMetadataEntity).findOneByOrFail({ id: created.id });
    expect(after.version).toBe(before.version);
    expect(after.vaultRef).toBe(before.vaultRef);
    expect(await vault.get(after.vaultRef)).toBe('synthetic-existing');
    expect([...vault.values.values()]).not.toContain('synthetic-rejected');
  });
  it('never deletes a succeeding rotation value while cleaning a failed concurrent candidate', async () => {
    const created = await service.create(tenant, actor, `QA_${randomUUID().replaceAll('-', '')}`, 'synthetic-base');
    let enter!: () => void;
    let release!: () => void;
    const entered = new Promise<void>((resolve) => {
      enter = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const originalDelete = vault.delete.bind(vault);
    let intercepted = false;
    vault.delete = async (ref) => {
      if (!intercepted && vault.values.get(ref) === 'synthetic-failed') {
        intercepted = true;
        enter();
        await gate;
      }
      await originalDelete(ref);
    };
    const rejected = service.rotate(tenant, failingActor, created.id, 'synthetic-failed').catch((error) => error);
    try {
      await entered;
      const succeeding = service.rotate(tenant, actor, created.id, 'synthetic-success');
      // PostgreSQL releases the failed transaction's lock on the SQL error.
      // Prove B commits while A cleanup is still paused, then let A delete only its nonce.
      await Promise.race([succeeding, new Promise((_, reject) => setTimeout(() => reject(new Error('Successor did not commit during paused cleanup')), 2000))]);
      release();
      await rejected;
      const current = await db.getRepository(SecretMetadataEntity).findOneByOrFail({ id: created.id });
      expect(await vault.get(current.vaultRef)).toBe('synthetic-success');
    } finally {
      release();
      vault.delete = originalDelete;
    }
  });

  it('rejects foreign tenants and revoked secret resolution', async () => {
    const created = await service.create(tenant, actor, `QA_${randomUUID().replaceAll('-', '')}`, 'synthetic-bound');
    await expect(service.rotate(foreign, actor, created.id, 'synthetic-foreign')).rejects.toThrow('Secret not found');
    await expect(service.revoke(foreign, actor, created.id)).rejects.toThrow('Secret not found');
    expect(await service.list(foreign)).toEqual([]);
    await db
      .getRepository(SecretBindingEntity)
      .save({ tenantId: tenant, deploymentRevisionId: revision, logicalName: 'API_KEY', secretMetadataId: created.id });
    expect(await service.resolveBindings(tenant, revision, ['API_KEY'])).toEqual({ API_KEY: 'synthetic-bound' });
    await service.revoke(tenant, actor, created.id);
    await expect(service.resolveBindings(tenant, revision, ['API_KEY'])).rejects.toThrow('Secret binding is unavailable');
    await expect(service.rotate(tenant, actor, created.id, 'synthetic-after-revoke')).rejects.toThrow('Secret is not active');
  });
  it('rolls failed revoke audit back without deleting the live value', async () => {
    const created = await service.create(tenant, actor, `QA_${randomUUID().replaceAll('-', '')}`, 'synthetic-live');
    await expect(service.revoke(tenant, failingActor, created.id)).rejects.toThrow('synthetic audit failure');
    const current = await db.getRepository(SecretMetadataEntity).findOneByOrFail({ id: created.id });
    expect(current.status).toBe('active');
    expect(await vault.get(current.vaultRef)).toBe('synthetic-live');
  });

  it('rolls back failed create instead of leaving metadata pointing at deleted value', async () => {
    const name = `QA_${randomUUID().replaceAll('-', '')}`;
    await expect(service.create(tenant, failingActor, name, 'synthetic-rejected')).rejects.toThrow('synthetic audit failure');
    expect(await db.getRepository(SecretMetadataEntity).findOneBy({ tenantId: tenant, name: name.toUpperCase() })).toBeNull();
  });
});
