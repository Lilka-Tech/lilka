/**
 * Recognizes lower-cased error messages that originate from Lilka's own
 * persistence layer (SQLite / TypeORM) rather than from a model provider.
 *
 * These must not be classified as `fallback_exhausted`: a provider produced a
 * valid response and the failure happened while journaling it, so telling the
 * user "no configured provider could complete generation" is misleading.
 */
const INTERNAL_PERSISTENCE_ERROR_MARKERS = [
  'sqlite_constraint',
  'sqlite_busy',
  'sqlite_locked',
  'sqlite_error',
  'unique constraint failed',
  'database is locked',
  'querytransactionerror',
  'queryfailederror',
  'trace_event_entity',
  'execution_trace_entity',
  'execution_model_call_entity',
];

export function isInternalPersistenceError(lowerCasedMessage: string): boolean {
  return INTERNAL_PERSISTENCE_ERROR_MARKERS.some((marker) => lowerCasedMessage.includes(marker));
}
