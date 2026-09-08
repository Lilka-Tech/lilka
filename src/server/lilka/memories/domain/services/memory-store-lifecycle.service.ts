import { createHash } from 'node:crypto';
import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { MemoryBackendKind, MemoryStoreScope } from '../memory-runtime.types';

export type StoreLifecycleBinding = { backend: MemoryBackendKind; scope: MemoryStoreScope; dataDir: string };
export type StoreLifecycleState = 'new' | 'unverified' | 'write-started' | 'ready' | 'missing';

/** Internal observations only. No model tool may assert initialization or emptiness. */
@Injectable()
export class MemoryStoreLifecycleService implements OnApplicationBootstrap {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.db.query(`CREATE TABLE IF NOT EXISTS memory_store_lifecycle (
      bindingKey text PRIMARY KEY NOT NULL, state text NOT NULL,
      observedAt datetime NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  }

  private key(binding: StoreLifecycleBinding): string {
    return createHash('sha256')
      .update(JSON.stringify([binding.backend, binding.scope.type, binding.scope.id, binding.dataDir]))
      .digest('hex');
  }

  async read(binding: StoreLifecycleBinding): Promise<StoreLifecycleState | null> {
    const rows: Array<{ state: StoreLifecycleState }> = await this.db.query('SELECT state FROM memory_store_lifecycle WHERE bindingKey = ?', [
      this.key(binding),
    ]);
    return rows[0]?.state ?? null;
  }

  /** Must be called under the store lock, before creating its root or process. */
  async observe(binding: StoreLifecycleBinding, observation: { rootExists: boolean; databaseExists: boolean }): Promise<StoreLifecycleState> {
    if (observation.databaseExists && !observation.rootExists) throw new Error('Invalid store observation');
    return runSerializedTransaction(this.db, async (manager) => {
      const key = this.key(binding);
      const rows: Array<{ state: StoreLifecycleState }> = await manager.query('SELECT state FROM memory_store_lifecycle WHERE bindingKey = ?', [key]);
      const previous = rows[0]?.state;
      let state: StoreLifecycleState;
      if (!previous) state = observation.rootExists ? 'unverified' : 'new';
      else if (previous === 'ready' && !observation.databaseExists) state = 'missing';
      else if (previous === 'new' && observation.databaseExists) state = 'unverified';
      else state = previous;
      await manager.query(
        `INSERT INTO memory_store_lifecycle(bindingKey, state) VALUES (?, ?)
        ON CONFLICT(bindingKey) DO UPDATE SET state=excluded.state, observedAt=CURRENT_TIMESTAMP`,
        [key, state],
      );
      return state;
    });
  }

  /** Durable before the provider mutation; a crash can never turn this back into new. */
  async startWrite(binding: StoreLifecycleBinding): Promise<void> {
    await runSerializedTransaction(this.db, async (manager) => {
      const key = this.key(binding);
      const rows: Array<{ state: StoreLifecycleState }> = await manager.query('SELECT state FROM memory_store_lifecycle WHERE bindingKey = ?', [key]);
      if (!rows[0] || rows[0].state === 'missing') throw new Error('Memory store requires initialization reconciliation');
      await manager.query("UPDATE memory_store_lifecycle SET state = 'write-started', observedAt=CURRENT_TIMESTAMP WHERE bindingKey = ?", [key]);
    });
  }

  /** Called only after successful provider readback, never from a missing-file probe. */
  async confirmReady(binding: StoreLifecycleBinding): Promise<void> {
    await runSerializedTransaction(this.db, async (manager) => {
      const key = this.key(binding);
      const rows: Array<{ state: StoreLifecycleState }> = await manager.query('SELECT state FROM memory_store_lifecycle WHERE bindingKey = ?', [key]);
      if (!rows[0] || rows[0].state === 'missing') throw new Error('Memory store requires initialization reconciliation');
      await manager.query("UPDATE memory_store_lifecycle SET state = 'ready', observedAt=CURRENT_TIMESTAMP WHERE bindingKey = ?", [key]);
    });
  }
}
