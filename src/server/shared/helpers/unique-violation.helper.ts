/** Detects a database unique-constraint violation across SQLite and PostgreSQL drivers. */
export function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as { code?: unknown; driverError?: { code?: unknown }; message?: unknown };
  const code = typeof record.code === 'string' ? record.code : record.driverError?.code;
  if (code === '23505' || code === 'SQLITE_CONSTRAINT_UNIQUE') return true;
  const message = record.message;
  return typeof message === 'string' && /unique constraint|duplicate key value/i.test(message);
}
