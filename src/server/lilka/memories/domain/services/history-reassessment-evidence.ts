import type { HistoryDeletionProviderOperation } from '../entities/history-deletion.entity';
import type { HistorySourceEntity } from '../entities/history-source.entity';
import type { MemoryCurationWriteEntity } from '../entities/memory-curation-write.entity';
import { memoryRecordIdentity } from './memory-record-identity';

/** Pure admission check. The caller must load a complete, store-scoped snapshot
 * and independently authorize policy/project access before reading any payload.
 * This does not grant access, enqueue work, or declare a provider fact correct. */
export function selectReassessmentEvidence(input: {
  principalId: string;
  operation: HistoryDeletionProviderOperation;
  writes: MemoryCurationWriteEntity[];
  sources: HistorySourceEntity[];
  deletedSourceIds: ReadonlySet<string>;
}): string[] {
  const { operation, principalId } = input;
  if (operation.action !== 'reassess' || operation.state !== 'pending') throw new Error('Reassessment operation is not pending');
  if (operation.scopeType !== 'user' && operation.scopeType !== 'project') throw new Error('Unsupported reassessment scope');
  if (operation.scopeType === 'user' && operation.scopeId !== principalId) throw new Error('Reassessment principal mismatch');
  const target = input.writes.find((write) => write.id === operation.writeId && !write.supersededByBatchId);
  if (!target || target.backend !== operation.backend || target.scopeType !== operation.scopeType || target.scopeId !== operation.scopeId) {
    throw new Error('Reassessment target mismatch');
  }
  const identity = memoryRecordIdentity(target);
  if (!identity) throw new Error('Reassessment record identity is unknown');
  const peers = input.writes.filter((write) => !write.supersededByBatchId && memoryRecordIdentity(write) === identity);
  // Failed writes are not evidence of absence, and unknown/running writes are
  // not evidence of an independent contribution. Reconcile before proceeding.
  if (peers.some((write) => write.status !== 'completed')) throw new Error('Reassessment writes require reconciliation');
  if (peers.some((write) => !write.sourceIds?.length)) throw new Error('Reassessment provenance is incomplete');
  const removed = new Set([...operation.removedSourceIds, ...input.deletedSourceIds]);
  const retained = [...new Set(peers.flatMap((write) => write.sourceIds!))].filter((id) => !removed.has(id)).sort();
  if (!retained.length || retained.length > 1000) throw new Error('Reassessment requires between 1 and 1000 remaining sources');
  const sources = new Map(input.sources.map((source) => [source.id, source]));
  for (const id of retained) {
    const source = sources.get(id);
    if (!source || source.principalId !== principalId || source.state !== 'available') throw new Error('Reassessment source is unavailable');
    if (operation.scopeType === 'project' && source.projectId !== operation.scopeId) throw new Error('Reassessment source project mismatch');
  }
  return retained;
}
