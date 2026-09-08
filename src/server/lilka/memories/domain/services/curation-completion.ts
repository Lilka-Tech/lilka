import type { ChronicleEntity } from '../entities/chronicle.entity';
import type { CurationBatchEntity } from '../entities/curation-batch.entity';
import type { MemoryCurationWriteEntity } from '../entities/memory-curation-write.entity';

/** A runner success is not proof of publication or provider success. */
export function curationCompletionState(
  batch: Pick<CurationBatchEntity, 'purpose' | 'sources'>,
  taskCompleted: boolean,
  writes: Pick<MemoryCurationWriteEntity, 'status'>[],
  chronicles: Pick<ChronicleEntity, 'localDate'>[],
): 'completed' | 'partial' | 'unknown' {
  if (writes.some((write) => write.status === 'unknown' || write.status === 'running')) return 'unknown';
  if (!taskCompleted || writes.some((write) => write.status === 'failed')) return 'partial';
  if (batch.purpose === 'chronicle') {
    const days = new Set(chronicles.map((chronicle) => chronicle.localDate));
    if (batch.sources.some((source) => !days.has(source.localDate))) return 'partial';
  }
  // No writes is a valid memory no-op: never manufacture facts to satisfy a count.
  return 'completed';
}
