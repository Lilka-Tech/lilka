import type { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const CURATION_READ_LIMITS = { calls: 200, textCharacters: 1_000_000, imageBytes: 16 * 1024 * 1024 };
export class CurationReadBudgetExceeded extends Error {
  constructor() {
    super('Curation evidence read budget exhausted');
  }
}

/** Charge before returning evidence. Retries consume budget too; a lost response
 * cannot be distinguished from evidence already delivered to the model. */
export async function reserveCurationRead(
  db: DataSource,
  taskId: string,
  textCharacters: number,
  imageBytes: number,
  limits = CURATION_READ_LIMITS,
): Promise<void> {
  if (!taskId || ![textCharacters, imageBytes, ...Object.values(limits)].every((value) => Number.isSafeInteger(value) && value >= 0))
    throw new Error('Invalid curation read budget');
  await runSerializedTransaction(db, async (manager) => {
    await manager.query(`CREATE TABLE IF NOT EXISTS history_curation_read_budget (
      taskId varchar PRIMARY KEY NOT NULL, calls integer NOT NULL,
      textCharacters integer NOT NULL, imageBytes integer NOT NULL)`);
    await manager.query('INSERT OR IGNORE INTO history_curation_read_budget VALUES (?, 0, 0, 0)', [taskId]);
    const [usage] = await manager.query('SELECT calls, textCharacters, imageBytes FROM history_curation_read_budget WHERE taskId = ?', [taskId]);
    if (usage.calls + 1 > limits.calls || usage.textCharacters + textCharacters > limits.textCharacters || usage.imageBytes + imageBytes > limits.imageBytes)
      throw new CurationReadBudgetExceeded();
    await manager.query(
      'UPDATE history_curation_read_budget SET calls = calls + 1, textCharacters = textCharacters + ?, imageBytes = imageBytes + ? WHERE taskId = ?',
      [textCharacters, imageBytes, taskId],
    );
  });
}
