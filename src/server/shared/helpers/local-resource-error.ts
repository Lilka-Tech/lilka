const markers = [
  'CONTEXT_SOURCE_CAPACITY',
  'ACP_STDOUT_FRAME_CAPACITY',
  'COMMITTED_CONVERSATION_PREFIX_',
  'JOURNAL_TRANSCRIPT_',
  'MESSAGE_JOURNAL_REFERENCE_',
  'SQLITE_FULL',
  'SQLITE_TRANSACTION_RECOVERY_REQUIRED',
  'SQLITE_IOERR',
  'SUBAGENT_DIALOGUE_STORAGE_COUNTER_INVALID',
  'SUBAGENT_DIALOGUE_STORAGE_SCHEMA_CHANGED',
  'SUBAGENT_DIALOGUE_STORAGE_TRIGGER_MISSING',
  'LOCAL_RESOURCE_CAPACITY_EXCEEDED',
  'SUBAGENT_DIALOGUE_PERSISTENCE_FAILED',
  'SUBAGENT_DIALOGUE_STORAGE_QUOTA_EXCEEDED',
  'SUBAGENT_DIALOGUE_BUDGET_EXCEEDED',
  'SUBAGENT_DIALOGUE_CONTEXT_BUDGET_EXCEEDED',
  'STREAM_CAPACITY_EXCEEDED',
  'Stream retained-byte budget exceeded',
  'Dialogue live scope limit exceeded',
  'Dialogue live question limit exceeded',
  'Run transcript retention exceeds',
  'DIAGNOSTIC_STORAGE_QUOTA_EXCEEDED',
];
export class LocalResourceCapacityError extends Error {
  readonly code = 'LOCAL_RESOURCE_CAPACITY_EXCEEDED';
}
/** Bounded traversal of error wrappers. Ordinary tool validation/provider failures remain recoverable. */
export function findLocalResourceError(value: unknown): Error | undefined {
  const pending = [{ value, depth: 0 }];
  const seen = new Set<unknown>();
  for (let visited = 0; pending.length && visited < 32; visited++) {
    const next = pending.shift()!;
    if (seen.has(next.value)) continue;
    seen.add(next.value);
    if (next.value instanceof LocalResourceCapacityError) return next.value;
    const record = next.value && typeof next.value === 'object' ? (next.value as Record<string, unknown>) : undefined;
    const text = typeof next.value === 'string' ? next.value : typeof record?.message === 'string' ? record.message : '';
    const code = typeof record?.code === 'string' ? record.code : '';
    if (
      code.startsWith('SQLITE_IOERR_') ||
      code.startsWith('COMMITTED_CONVERSATION_PREFIX_') ||
      code.startsWith('JOURNAL_TRANSCRIPT_') ||
      code.startsWith('MESSAGE_JOURNAL_REFERENCE_') ||
      markers.some((marker) => text.includes(marker) || code === marker)
    ) {
      return next.value instanceof Error ? next.value : new LocalResourceCapacityError(text || code, { cause: next.value });
    }
    if (record && next.depth < 8) {
      if (Array.isArray(record.errors)) {
        for (let index = 0; index < record.errors.length && pending.length < 32; index++) pending.push({ value: record.errors[index], depth: next.depth + 1 });
      }
      for (const key of ['cause', 'originalError', 'error', 'driverError']) {
        if (record[key] !== undefined && pending.length < 32) pending.push({ value: record[key], depth: next.depth + 1 });
      }
    }
  }
  return undefined;
}
