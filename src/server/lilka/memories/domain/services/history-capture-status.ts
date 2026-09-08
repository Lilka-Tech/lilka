import type { EntityManager } from 'typeorm';
import { HistoryCaptureStatusSchema } from '@/server/shared/schemas/history-capture-status.schema';

export const HISTORY_CAPTURE_STATUS_TABLE = `CREATE TABLE IF NOT EXISTS history_capture_status (
  principalId varchar NOT NULL, id varchar NOT NULL, deviceId varchar NOT NULL,
  sessionId varchar NOT NULL, policyVersion integer NOT NULL, observedAt varchar NOT NULL,
  state varchar NOT NULL, receivedAt datetime NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(principalId,id))`;

export async function listHistoryCaptureStatuses(manager: EntityManager, principalId: string) {
  if (!(await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name='history_capture_status'")).length) return [];
  const rows = await manager.query(
    `SELECT id,deviceId,sessionId,policyVersion,observedAt,state,receivedAt FROM history_capture_status
    WHERE principalId=? ORDER BY receivedAt DESC,id DESC LIMIT 20`,
    [principalId],
  );
  return rows.map((row: Record<string, unknown>) => ({
    ...HistoryCaptureStatusSchema.parse({
      id: row.id,
      deviceId: row.deviceId,
      sessionId: row.sessionId,
      policyVersion: row.policyVersion,
      observedAt: row.observedAt,
      state: row.state,
    }),
    receivedAt: String(row.receivedAt),
  }));
}

/** Call inside the same transaction as current consent validation. Receipt time,
 * not the untrusted device clock, governs diagnostic retention and ordering. */
export async function recordHistoryCaptureStatus(manager: EntityManager, principalId: string, value: unknown, retentionDays: number) {
  const event = HistoryCaptureStatusSchema.parse(value);
  if (!Number.isInteger(retentionDays) || retentionDays < 1) throw new Error('Invalid status retention');
  const [existing] = await manager.query('SELECT deviceId,sessionId,policyVersion,observedAt,state FROM history_capture_status WHERE principalId=? AND id=?', [
    principalId,
    event.id,
  ]);
  const fields = ['deviceId', 'sessionId', 'policyVersion', 'observedAt', 'state'] as const;
  if (existing && fields.some((field) => existing[field] !== event[field])) throw new Error('Capture status identity conflict');
  if (!existing)
    await manager.query(
      `INSERT INTO history_capture_status(principalId,id,deviceId,sessionId,policyVersion,observedAt,state)
    VALUES(?,?,?,?,?,?,?)`,
      [principalId, event.id, event.deviceId, event.sessionId, event.policyVersion, event.observedAt, event.state],
    );
  await expireHistoryCaptureStatus(manager, principalId, retentionDays);
  return { id: event.id };
}

export async function expireHistoryCaptureStatus(manager: EntityManager, principalId: string, retentionDays: number, now = new Date()) {
  if (!Number.isInteger(retentionDays) || retentionDays < 1 || !Number.isFinite(now.getTime())) throw new Error('Invalid status retention');
  // Legacy fixture databases and upgrade states may predate diagnostics.
  if (!(await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name='history_capture_status'")).length) return;
  await manager.query(
    `DELETE FROM history_capture_status WHERE principalId=? AND
    (receivedAt <= datetime(?, ?) OR id NOT IN
      (SELECT id FROM history_capture_status WHERE principalId=? ORDER BY receivedAt DESC,id DESC LIMIT 1000))`,
    [principalId, now.toISOString(), `-${retentionDays} days`, principalId],
  );
}
