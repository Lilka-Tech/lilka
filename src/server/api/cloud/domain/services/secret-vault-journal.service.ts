import { randomUUID } from 'node:crypto';
import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, Repository } from 'typeorm';
import { SecretVaultJournalEntity } from '../entities/secret-vault-journal.entity';
import { SecretVaultPort } from './secret-vault.service';

@Injectable()
export class SecretVaultJournalService {
  constructor(
    private readonly vault: SecretVaultPort,
    @InjectRepository(SecretVaultJournalEntity) private readonly journal: Repository<SecretVaultJournalEntity>,
  ) {}

  async reserve(tenantId: string, secretId: string, namespace: 'cloud' | 'managed' = 'cloud'): Promise<SecretVaultJournalEntity> {
    if (namespace !== 'cloud' && namespace !== 'managed') throw new Error('Invalid secret candidate namespace');
    const id = randomUUID();
    const storageId = `${namespace}-candidate_${id}`;
    const vaultRef = this.vault.referenceFor(tenantId, storageId, 1);
    // Commit intent before any bytes reach the vault. An ambiguous reservation
    // commit never proceeds to put; its known reference is still safely reconcilable.
    return this.journal.save(this.journal.create({ id, tenantId, secretId, storageId, vaultRef, state: 'reserved' }));
  }

  async write(manager: EntityManager, candidate: SecretVaultJournalEntity, plaintext: string): Promise<string> {
    const repo = manager.getRepository(SecretVaultJournalEntity);
    const row = await repo.findOne({
      where: { id: candidate.id, tenantId: candidate.tenantId, secretId: candidate.secretId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!row || row.state !== 'reserved' || row.vaultRef !== candidate.vaultRef || row.storageId !== candidate.storageId || !row.storageId)
      throw new ConflictException('Secret candidate is no longer writable');
    const ref = await this.vault.put(row.tenantId, row.storageId, 1, plaintext);
    if (ref !== row.vaultRef) throw new Error('Vault reference reservation mismatch');
    // The row lock fences reconciliation until promotion commits, or the SQL
    // transaction aborts. Retired intents can never be promoted by a late writer.
    row.state = 'promoted';
    await repo.save(row);
    return ref;
  }

  async retire(manager: EntityManager, tenantId: string, secretId: string, vaultRef: string): Promise<string> {
    const repo = manager.getRepository(SecretVaultJournalEntity);
    const current = await repo.findOne({ where: { vaultRef }, lock: { mode: 'pessimistic_write' } });
    if (current && (current.tenantId !== tenantId || current.secretId !== secretId)) throw new ConflictException('Secret retirement authority mismatch');
    const saved = await repo.save(
      current ? { ...current, state: 'retired' as const } : repo.create({ id: randomUUID(), tenantId, secretId, storageId: null, vaultRef, state: 'retired' }),
    );
    return saved.id;
  }

  /** Never scans files or infers ownership from age, paths or missing tenant rows. */
  async reconcile(limit = 100): Promise<{ checked: number; protected: number; cleaned: number; failed: number }> {
    const result = { checked: 0, protected: 0, cleaned: 0, failed: 0 };
    const ids: Array<{ id: string }> = await this.journal.query(
      `SELECT id FROM cloud_secret_vault_journal ORDER BY "checkedAt" ASC NULLS FIRST, "createdAt" ASC LIMIT $1`,
      [Math.max(1, Math.min(limit, 1000))],
    );
    for (const { id } of ids) {
      try {
        const state = await this.reconcileOne(id);
        if (state) {
          result.checked++;
          result[state]++;
        }
      } catch {
        result.failed++;
      }
    }
    return result;
  }

  async reconcileOne(id: string): Promise<'protected' | 'cleaned' | 'failed' | null> {
    return this.journal.manager.transaction(async (manager) => {
      const repo = manager.getRepository(SecretVaultJournalEntity);
      const row = await repo
        .createQueryBuilder('candidate')
        .where('candidate.id = :id', { id })
        .setLock('pessimistic_write')
        .setOnLocked('skip_locked')
        .getOne();
      if (!row) return null;
      // Cross-tenant and cross-store checks intentionally have NO tenant filter.
      // A foreign/corrupt active pointer must protect bytes rather than delete them.
      const [cloud] = await manager.query(`SELECT EXISTS(SELECT 1 FROM cloud_secret_metadata WHERE "vaultRef"=$1 AND status='active') AS active`, [
        row.vaultRef,
      ]);
      const [namespace] = await manager.query(`SELECT to_regclass('api_project_secret_metadata') IS NOT NULL AS installed`);
      const [managed] = namespace.installed
        ? await manager.query(`SELECT EXISTS(SELECT 1 FROM api_project_secret_metadata WHERE "vaultRef"=$1 AND status='active') AS active`, [row.vaultRef])
        : [{ active: false }];
      row.checkedAt = new Date();
      if (cloud.active || managed.active) {
        row.errorCode = null;
        await repo.save(row);
        return 'protected';
      }
      row.state = 'retired';
      row.cleanupAttempts++;
      try {
        await this.vault.delete(row.vaultRef);
        row.errorCode = null;
      } catch {
        row.errorCode = 'VAULT_CLEANUP_UNAVAILABLE';
      }
      await repo.save(row);
      // Keep retirement tombstones: a filesystem write already in flight when
      // its DB connection died may publish late. Subsequent sweeps revisit the
      // exact immutable ref, so late bytes remain tracked and cannot be promoted.
      return row.errorCode ? 'failed' : 'cleaned';
    });
  }

  async status(tenantId: string) {
    const counts = await this.journal
      .createQueryBuilder('entry')
      .select('entry.state', 'state')
      .addSelect('COUNT(*)', 'count')
      .where('entry.tenantId = :tenantId', { tenantId })
      .groupBy('entry.state')
      .getRawMany<{ state: string; count: string }>();
    const latest = await this.journal
      .createQueryBuilder('entry')
      .select('MAX(entry.checkedAt)', 'checkedAt')
      .where('entry.tenantId = :tenantId', { tenantId })
      .getRawOne<{ checkedAt: Date | null }>();
    return {
      counts: Object.fromEntries(counts.map((row) => [row.state, Number(row.count)])),
      cleanupFailures: await this.journal.countBy({ tenantId, errorCode: 'VAULT_CLEANUP_UNAVAILABLE' }),
      lastCheckedAt: latest?.checkedAt ?? null,
    };
  }
}
