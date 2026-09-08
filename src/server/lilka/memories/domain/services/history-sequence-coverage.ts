import type { EntityManager } from 'typeorm';

export type SequenceCoverage = { lastSequence: number; missing: Array<[number, number]> };

export async function listHistoryDeliveryGaps(
  manager: EntityManager,
  principalId: string,
): Promise<Array<{ sessionId: string; missingCount: number; updatedAt: string }>> {
  if (!(await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name='history_capture_coverage'")).length) return [];
  const rows = await manager.query(
    `SELECT sessionId, missing, updatedAt FROM history_capture_coverage
    WHERE principalId=? AND missing!='[]' ORDER BY updatedAt DESC, sessionId LIMIT 20`,
    [principalId],
  );
  return rows.map((row: { sessionId: string; missing: string; updatedAt: string }) => ({
    sessionId: row.sessionId,
    updatedAt: row.updatedAt,
    missingCount: (JSON.parse(row.missing) as Array<[number, number]>).reduce((sum, [from, to]) => sum + to - from + 1, 0),
  }));
}

/** Compact missing ranges, corrected when delayed events arrive. No screen
 * content or guessed reason is stored: a sequence gap proves incomplete delivery. */
export function receiveHistorySequence(previous: SequenceCoverage, sequence: number): SequenceCoverage {
  if (!Number.isSafeInteger(sequence) || sequence < 0) throw new Error('Invalid history sequence');
  const missing = previous.missing.flatMap(([from, to]): Array<[number, number]> => {
    if (sequence < from || sequence > to) return [[from, to]];
    return [...(from < sequence ? [[from, sequence - 1] as [number, number]] : []), ...(sequence < to ? [[sequence + 1, to] as [number, number]] : [])];
  });
  if (sequence > previous.lastSequence + 1) missing.push([previous.lastSequence + 1, sequence - 1]);
  return { lastSequence: Math.max(sequence, previous.lastSequence), missing };
}

export async function recordHistorySequence(manager: EntityManager, principalId: string, deviceId: string, sessionId: string, sequence: number): Promise<void> {
  const [row] = await manager.query('SELECT lastSequence, missing FROM history_capture_coverage WHERE principalId=? AND deviceId=? AND sessionId=?', [
    principalId,
    deviceId,
    sessionId,
  ]);
  let previous: SequenceCoverage = row ? { lastSequence: row.lastSequence, missing: JSON.parse(row.missing) } : { lastSequence: -1, missing: [] };
  if (!row) {
    // A desktop session may survive a server update. Reconstruct from existing
    // receipt identities rather than labeling previously received data missing.
    const receipts = await manager.query(
      `SELECT CAST(substr(sourceKey,38) AS INTEGER) AS sequence FROM history_source_entity
      WHERE principalId=? AND deviceId=? AND kind='computer-history' AND sourceKey LIKE ? ORDER BY sequence`,
      [principalId, deviceId, `${sessionId}:%`],
    );
    for (const receipt of receipts) previous = receiveHistorySequence(previous, receipt.sequence);
  }
  const coverage = receiveHistorySequence(previous, sequence);
  await manager.query(
    `INSERT INTO history_capture_coverage(principalId,deviceId,sessionId,lastSequence,missing)
    VALUES(?,?,?,?,?) ON CONFLICT(principalId,deviceId,sessionId) DO UPDATE SET
    lastSequence=excluded.lastSequence, missing=excluded.missing, updatedAt=CURRENT_TIMESTAMP`,
    [principalId, deviceId, sessionId, coverage.lastSequence, JSON.stringify(coverage.missing)],
  );
}
