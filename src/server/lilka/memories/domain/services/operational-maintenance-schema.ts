import { createHash } from 'node:crypto';
import type { QueryRunner } from 'typeorm';

// Complete schema observed and exercised in the pinned 2.0.3 provider fixture.
// A different migration lineage must be inspected, not automatically accepted.
// Public integrity checksum for a pinned artifact/schema, not an authentication secret.
// nestjs-doctor-ignore-next-line security/no-hardcoded-secrets
const VERIFIED_SCHEMA = 'ad6c8a19c4eed725ec6531e0c2f40e0a1ad2a109bbe50f28c1886d0ddc448900';
export async function verifyOperationalMaintenanceSchema(db: Pick<QueryRunner, 'query' | 'isTransactionActive'>): Promise<void> {
  if (!db.isTransactionActive) throw new Error('Schema verification requires a maintenance transaction');
  const rows = await db.query('SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY type,name LIMIT 1001');
  if (rows.length > 1000) throw new Error('Operational schema exceeds inspection budget');
  const fields = rows.map((row: Record<string, unknown>) => [row.type, row.name, row.tbl_name, row.sql]);
  if (fields.some((row: unknown[]) => row.some((value) => typeof value !== 'string'))) throw new Error('Invalid operational schema metadata');
  const serialized = JSON.stringify(fields);
  if (Buffer.byteLength(serialized) > 1024 * 1024 || createHash('sha256').update(serialized).digest('hex') !== VERIFIED_SCHEMA) {
    throw new Error('Operational schema is not verified for selective maintenance');
  }
}
