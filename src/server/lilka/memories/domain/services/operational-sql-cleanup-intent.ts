import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { HistoryDeletionEntity } from '../entities/history-deletion.entity';
import { MemoryBackendKind } from '../memory-runtime.types';

type SqlCleanupTarget = { deletionId: string; principalId: string; writeId: string; scopeType: 'user' | 'project'; scopeId: string };

export async function reserveOperationalSqlCleanup(
  db: DataSource,
  target: SqlCleanupTarget,
  intent: { beforeHash: string; afterHash: string; removedPageIds: string[] },
) {
  const captured = { ...intent, removedPageIds: [...intent.removedPageIds] };
  if (
    !/^[a-f0-9]{64}$/.test(captured.beforeHash) ||
    !/^[a-f0-9]{64}$/.test(captured.afterHash) ||
    captured.beforeHash === captured.afterHash ||
    !captured.removedPageIds.length ||
    captured.removedPageIds.length > 128 ||
    new Set(captured.removedPageIds).size !== captured.removedPageIds.length ||
    captured.removedPageIds.some((id) => !/^[a-f0-9]{32}$/.test(id))
  )
    throw new Error('Invalid SQL cleanup intent');
  const owner = { ...target };
  await runSerializedTransaction(db, async (manager) => {
    const repo = manager.getRepository(HistoryDeletionEntity);
    const deletion = await repo.findOneByOrFail({ id: owner.deletionId, principalId: owner.principalId });
    const item = deletion.providerOperations.find((value) => value.writeId === owner.writeId);
    if (
      deletion.state !== 'provider-pending' ||
      item?.backend !== MemoryBackendKind.OPERATIONAL ||
      item.scopeType !== owner.scopeType ||
      item.scopeId !== owner.scopeId ||
      (owner.scopeType === 'user' && owner.scopeId !== owner.principalId) ||
      !((item.action === 'remove' && item.state === 'logical-removed') || (item.action === 'reassess' && item.state === 'reassessed'))
    ) {
      throw new Error('SQL cleanup is not eligible');
    }
    if (item.sqlCleanup) {
      if (
        item.sqlCleanup.state !== 'unknown' ||
        item.sqlCleanup.beforeHash !== captured.beforeHash ||
        item.sqlCleanup.afterHash !== captured.afterHash ||
        JSON.stringify(item.sqlCleanup.removedPageIds) !== JSON.stringify(captured.removedPageIds)
      )
        throw new Error('SQL cleanup requires reconciliation');
      return;
    }
    item.sqlCleanup = { version: 1, state: 'unknown', ...captured, reservedAt: new Date().toISOString() };
    await repo.save(deletion);
  });
}

/** Caller must read the hash under the authorized stopped-store lease and retain
 * that lease until this transaction completes. A preimage is retry eligibility,
 * not authorization to publish without checking the store again. */
export async function reconcileOperationalSqlCleanup(
  db: DataSource,
  target: SqlCleanupTarget,
  observedHash: string,
): Promise<'processed' | 'retry' | 'conflict'> {
  if (!/^[a-f0-9]{64}$/.test(observedHash)) throw new Error('Invalid SQL snapshot hash');
  const owner = { ...target };
  return runSerializedTransaction(db, async (manager) => {
    const repo = manager.getRepository(HistoryDeletionEntity);
    const deletion = await repo.findOneByOrFail({ id: owner.deletionId, principalId: owner.principalId });
    const item = deletion.providerOperations.find((value) => value.writeId === owner.writeId);
    if (
      deletion.state !== 'provider-pending' ||
      item?.backend !== MemoryBackendKind.OPERATIONAL ||
      item.scopeType !== owner.scopeType ||
      item.scopeId !== owner.scopeId ||
      (owner.scopeType === 'user' && owner.scopeId !== owner.principalId) ||
      !((item.action === 'remove' && item.state === 'logical-removed') || (item.action === 'reassess' && item.state === 'reassessed')) ||
      item.sqlCleanup?.version !== 1
    )
      throw new Error('SQL cleanup is not eligible');
    const intent = item.sqlCleanup;
    if (observedHash === intent.afterHash) {
      if (intent.state !== 'processed') {
        intent.state = 'processed';
        intent.processedAt = new Date().toISOString();
        await repo.save(deletion);
      }
      return 'processed';
    }
    // Never downgrade a previously confirmed publication or erase its evidence.
    if (intent.state === 'unknown' && observedHash === intent.beforeHash) return 'retry';
    return 'conflict';
  });
}
