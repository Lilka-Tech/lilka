import type { ResponsePartBatchEntity } from '../entities/response-part-batch.entity';

export function mapResponsePartBatchSummary(batch: ResponsePartBatchEntity) {
  let parts: Array<{ partIndex: number; type: string; occurredAt: Date; payload: Record<string, unknown>; toolCallId?: string | null }> | null = null;
  if (batch.body && !batch.purged) {
    try {
      const parsed = JSON.parse(batch.body) as unknown;
      if (Array.isArray(parsed)) {
        parts = parsed
          .filter((part): part is Record<string, unknown> => Boolean(part && typeof part === 'object'))
          .map((part) => ({
            partIndex: typeof part.partIndex === 'number' ? part.partIndex : 0,
            type: typeof part.type === 'string' ? part.type : 'unknown',
            occurredAt: part.occurredAt instanceof Date ? part.occurredAt : new Date(String(part.occurredAt ?? batch.firstOccurredAt)),
            payload: part.payload && typeof part.payload === 'object' && !Array.isArray(part.payload) ? (part.payload as Record<string, unknown>) : {},
            toolCallId: typeof part.toolCallId === 'string' ? part.toolCallId : null,
          }));
      }
    } catch {
      parts = null;
    }
  }
  return {
    id: batch.id,
    modelCallId: batch.modelCallId,
    messageId: batch.messageId ?? null,
    partIndexStart: batch.partIndexStart,
    partIndexEnd: batch.partIndexEnd,
    partCount: batch.partCount,
    bodyState: batch.purged ? ('purged' as const) : batch.body ? ('available' as const) : ('unavailable' as const),
    parts,
  };
}
