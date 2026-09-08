import type { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { ChronicleEntity } from '../entities/chronicle.entity';
import { CurationBatchEntity } from '../entities/curation-batch.entity';
import { HistorySettingEntity } from '../entities/history-setting.entity';
import { MemoryCurationWriteEntity } from '../entities/memory-curation-write.entity';

/** Explicit recovery only. Never changes an issued authority or replays sources. */
export async function retireStaleUnwrittenCuration(db: DataSource, batch: CurationBatchEntity, assertOwner: () => Promise<void>): Promise<boolean> {
  return runSerializedTransaction(db, async (manager) => {
    await assertOwner();
    const current = await manager.getRepository(CurationBatchEntity).findOneBy({ id: batch.id });
    if (!current || !['unknown', 'partial', 'failed'].includes(current.state) || JSON.stringify(current.authority) !== JSON.stringify(batch.authority))
      return false;
    // Even completed/failed intentions require provider-aware recovery; absence
    // of unresolved status alone is not proof that no external write occurred.
    if (await manager.getRepository(MemoryCurationWriteEntity).countBy({ batchId: batch.id })) return false;
    const setting = await manager.getRepository(HistorySettingEntity).findOneBy({
      principalId: batch.authority.principalId,
      scopeType: batch.authority.target.type,
      scopeId: batch.authority.target.id,
    });
    if (!setting) return false;
    const hasHistory = batch.sources.some((source) => source.kind === 'computer-history');
    const personal = hasHistory
      ? await manager.getRepository(HistorySettingEntity).findOneBy({
          principalId: batch.authority.principalId,
          scopeType: 'user',
          scopeId: batch.authority.principalId,
        })
      : undefined;
    if (hasHistory && !personal) return false;
    const captureRevoked = hasHistory && (personal!.version !== batch.authority.capturePolicyVersion || !personal!.policy.enabled);
    if (setting.version === batch.authority.policyVersion && !captureRevoked) return false;
    const tasks: { status: string; executionRunnerId: string | null; owned: number }[] = await manager.query(
      `
      SELECT status, executionRunnerId,
        (json_extract(triggerExecution, '$.curation.principalId') = ?
          AND json_extract(triggerExecution, '$.curation.target.type') = ?
          AND json_extract(triggerExecution, '$.curation.target.id') = ?
          AND ${batch.authority.target.type === 'user' ? 'projectId IS NULL AND userProfileId = ?' : 'projectId = ?'}) AS owned
      FROM task_entity WHERE json_extract(triggerExecution, '$.curation.batchId') = ?`,
      [batch.authority.principalId, batch.authority.target.type, batch.authority.target.id, batch.authority.target.id, batch.id],
    );
    if (!tasks.length || tasks.some((task) => task.owned !== 1 || task.executionRunnerId || !['completed', 'failed', 'cancelled'].includes(task.status)))
      return false;
    const publications = await manager.getRepository(ChronicleEntity).countBy({ batchId: batch.id });
    await assertOwner();
    const result = await manager.getRepository(CurationBatchEntity).update(
      { id: current.id, state: current.state },
      {
        state: 'cancelled',
        leaseToken: null,
        leaseUntil: null,
        errorCode: publications ? 'CURATION_POLICY_REVOKED_RESULTS_PRESERVED' : 'CURATION_POLICY_REVOKED',
      },
    );
    return result.affected === 1;
  });
}
