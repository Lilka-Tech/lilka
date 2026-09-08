import { createHash } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export type CurationSeedReviewSummary = { targetType: 'agent' | 'agency'; targetId: string; seedVersion: string; updatedAt: string };

export async function listCurationSeedReviews(db: DataSource): Promise<CurationSeedReviewSummary[]> {
  const exists = await db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='curation_seed_review'");
  if (!exists.length) return [];
  return db.query(`SELECT targetType, targetId, seedVersion, updatedAt FROM curation_seed_review
    WHERE reviewRequired = 1 ORDER BY updatedAt DESC, targetType, targetId LIMIT 20`);
}

/** Record drift without storing prompts or replacing user configuration. */
export async function recordCurationSeedReview(
  db: DataSource,
  input: {
    targetType: 'agent' | 'agency';
    targetId: string;
    seedVersion: string;
    expected: unknown;
    observed: unknown;
  },
): Promise<void> {
  const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const expectedHash = hash(input.expected);
  const observedHash = hash(input.observed);
  await runSerializedTransaction(db, async (manager) => {
    await manager.query(`CREATE TABLE IF NOT EXISTS curation_seed_review (
      targetType varchar NOT NULL, targetId varchar NOT NULL, seedVersion varchar NOT NULL,
      expectedHash varchar NOT NULL, observedHash varchar NOT NULL, reviewRequired integer NOT NULL,
      updatedAt datetime NOT NULL DEFAULT (datetime('now')), PRIMARY KEY(targetType, targetId, seedVersion))`);
    await manager.query(
      `INSERT INTO curation_seed_review(targetType, targetId, seedVersion, expectedHash, observedHash, reviewRequired)
      VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(targetType, targetId, seedVersion) DO UPDATE SET
      expectedHash=excluded.expectedHash, observedHash=excluded.observedHash, reviewRequired=excluded.reviewRequired, updatedAt=CURRENT_TIMESTAMP`,
      [input.targetType, input.targetId, input.seedVersion, expectedHash, observedHash, Number(expectedHash !== observedHash)],
    );
    // Review is actionable only against the currently evaluated seed version.
    // Retain prior fingerprints for diagnosis, but retire superseded warnings.
    // Do not infer version ordering from labels or wall-clock timestamps.
    await manager.query(
      `UPDATE curation_seed_review SET reviewRequired = 0
      WHERE targetType = ? AND targetId = ? AND seedVersion <> ?`,
      [input.targetType, input.targetId, input.seedVersion],
    );
  });
}
