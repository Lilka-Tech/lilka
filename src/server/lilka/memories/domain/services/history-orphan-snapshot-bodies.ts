import type { EntityManager } from 'typeorm';
import { z } from 'zod';

/** Internal cleanup primitive. Candidates must come from authorized removed
 * snapshots, never model/client input. Caller owns the serialized transaction.
 * This removes active SQLite rows only, not WAL/backups or physical remnants.
 */
export async function removeUnreferencedHistorySnapshotBodies(manager: EntityManager, candidates: readonly string[]): Promise<void> {
  const digests = [
    ...new Set(
      z
        .array(z.string().regex(/^[a-f0-9]{64}$/))
        .max(100)
        .parse(candidates),
    ),
  ];
  if (!manager.queryRunner?.isTransactionActive) throw new Error('Snapshot body cleanup requires a transaction');
  if (!digests.length) return;
  await manager.query(
    `DELETE FROM context_snapshot_body_entity
    WHERE digest IN (${digests.map(() => '?').join(',')})
      AND NOT EXISTS (SELECT 1 FROM context_snapshot_entity snapshot
        WHERE snapshot.bodyDigest = context_snapshot_body_entity.digest)`,
    digests,
  );
}
