import type { MemoryCurationWriteEntity } from '../entities/memory-curation-write.entity';
import { reassessmentProviderOperation, reassessmentProviderState } from './reassessment-provider-operation';

/** Read-only prerequisite for linking new evidence to an already audited record.
 * This neither publishes provenance nor authorizes a caller or a new scope. */
export function provenanceRecordRead(write: MemoryCurationWriteEntity) {
  if (write.status !== 'completed' || write.supersededByBatchId) throw new Error('Only current completed records can receive provenance');
  const plan = reassessmentProviderOperation(write, {
    outcome: 'remove',
    reason: 'Read-only identity planning; no deletion is authorized or dispatched',
    reviewedSourceIds: write.sourceIds ?? [],
  });
  return {
    identity: plan.identity,
    backend: plan.backend,
    scopeId: plan.scopeId,
    read: plan.read,
    assertUnchanged(result: unknown, error?: unknown): void {
      // For the internal removal plan, absence is "desired", not "original".
      // Only exact original content is eligible; never recreate a missing record.
      if (reassessmentProviderState(plan, result, error) !== 'original') {
        throw new Error('Current provider content does not support provenance reuse');
      }
    },
  };
}
