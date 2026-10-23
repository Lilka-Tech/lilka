import type { DataSource, EntityManager } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
/** Lazy, transactional migration keeps immutable plan metadata separate from per-worker results. */
export class NormalizedTeamStore<T extends { workers: Array<Record<string, any>> }> {
  constructor(private db: DataSource) {}
  async prepare(manager: EntityManager) {
    await manager.query(
      'CREATE TABLE IF NOT EXISTS acp_subagent_team_worker (leaderConversationId TEXT NOT NULL REFERENCES acp_subagent_team_plan(leaderConversationId) ON DELETE CASCADE, workerIndex INTEGER NOT NULL, revision INTEGER NOT NULL DEFAULT 0, worker TEXT NOT NULL, PRIMARY KEY(leaderConversationId,workerIndex))',
    );
  }
  private async read(manager: EntityManager, id: string): Promise<T | null> {
    const [row] = await manager.query('SELECT plan FROM acp_subagent_team_plan WHERE leaderConversationId=?', [id]);
    if (!row) return null;
    const saved = JSON.parse(row.plan);
    if (
      saved.version !== 1 ||
      (saved.storageVersion !== undefined && saved.storageVersion !== 2) ||
      (saved.storageVersion !== 2 && !Array.isArray(saved.workers))
    )
      throw new Error('ACP_TEAM_PLAN_VERSION_INVALID');
    if (saved.storageVersion !== 2) {
      for (const [index, worker] of saved.workers.entries())
        await manager.query('INSERT OR IGNORE INTO acp_subagent_team_worker(leaderConversationId,workerIndex,worker) VALUES (?,?,?)', [
          id,
          index,
          JSON.stringify(worker),
        ]);
      const { workers: _workers, ...metadata } = saved;
      await manager.query('UPDATE acp_subagent_team_plan SET plan=? WHERE leaderConversationId=?', [
        JSON.stringify({ ...metadata, storageVersion: 2, workerCount: saved.workers.length }),
        id,
      ]);
    }
    const workers = await manager.query('SELECT workerIndex,worker,revision FROM acp_subagent_team_worker WHERE leaderConversationId=? ORDER BY workerIndex', [
      id,
    ]);
    const expectedCount = saved.storageVersion === 2 ? saved.workerCount : saved.workers.length;
    if (!Number.isSafeInteger(expectedCount) || workers.length !== expectedCount || workers.some((row: any, index: number) => row.workerIndex !== index))
      throw new Error('ACP_TEAM_WORKER_STATE_CORRUPT');
    return { ...saved, workers: workers.map((row: any) => JSON.parse(row.worker)) } as T;
  }
  load(id: string): Promise<T | null> {
    return runSerializedTransaction(this.db, async (manager) => {
      await this.prepare(manager);
      return this.read(manager, id);
    });
  }
  async loadWorker(id: string, index: number): Promise<T['workers'][number]> {
    return runSerializedTransaction(this.db, async (manager) => {
      await this.prepare(manager);
      const [metadata] = await manager.query('SELECT plan FROM acp_subagent_team_plan WHERE leaderConversationId=?', [id]);
      if (!metadata) throw new Error('ACP_TEAM_PLAN_NOT_FOUND');
      if (JSON.parse(metadata.plan).storageVersion !== 2) await this.read(manager, id);
      const [row] = await manager.query('SELECT worker FROM acp_subagent_team_worker WHERE leaderConversationId=? AND workerIndex=?', [id, index]);
      if (!row) throw new Error('ACP_TEAM_WORKER_STATE_CORRUPT');
      return JSON.parse(row.worker);
    });
  }
  updateWorker(id: string, index: number, change: (worker: T['workers'][number]) => void): Promise<void> {
    return runSerializedTransaction(this.db, async (manager) => {
      await this.prepare(manager);
      const [metadata] = await manager.query('SELECT plan FROM acp_subagent_team_plan WHERE leaderConversationId=?', [id]);
      if (!metadata) throw new Error('ACP_TEAM_PLAN_NOT_FOUND');
      const plan = JSON.parse(metadata.plan);
      if (plan.storageVersion !== 2) await this.read(manager, id);
      const [row] = await manager.query('SELECT worker,revision FROM acp_subagent_team_worker WHERE leaderConversationId=? AND workerIndex=?', [id, index]);
      if (!row) throw new Error('ACP_TEAM_WORKER_STATE_CORRUPT');
      if (!Number.isSafeInteger(index) || index < 0 || (plan.storageVersion === 2 && index >= plan.workerCount))
        throw new Error('ACP_TEAM_WORKER_STATE_CORRUPT');
      const worker = JSON.parse(row.worker);
      change(worker);
      const serialized = JSON.stringify(worker);
      if (serialized === row.worker) return;
      await manager.query('UPDATE acp_subagent_team_worker SET worker=?,revision=revision+1 WHERE leaderConversationId=? AND workerIndex=? AND revision=?', [
        serialized,
        id,
        index,
        row.revision,
      ]);
      const [updated] = await manager.query('SELECT changes() AS count');
      if (updated.count !== 1) throw new Error('ACP_TEAM_WORKER_REVISION_CONFLICT');
    });
  }
}
