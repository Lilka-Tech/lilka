import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

@Injectable()
export class HistoryDeletionSchemaMigrationSeed implements OnApplicationBootstrap {
  constructor(@InjectDataSource() private readonly db: DataSource) {}
  async onApplicationBootstrap(): Promise<void> {
    await runSerializedTransaction(this.db, async (manager) => {
      await manager.query(`CREATE TABLE IF NOT EXISTS history_deletion_entity (
        id varchar PRIMARY KEY NOT NULL, principalId varchar NOT NULL, requestKey varchar NOT NULL,
        sourceIds text NOT NULL, chronicleIds text NOT NULL, batchIds text NOT NULL,
        providerOperations text NOT NULL, state varchar NOT NULL DEFAULT ('pending'), errorCode text,
        createdAt datetime NOT NULL DEFAULT (datetime('now')),
        updatedAt datetime NOT NULL DEFAULT (datetime('now')))`);
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS IDX_history_deletion_request ON history_deletion_entity(principalId, requestKey)');
      const columns: Array<{ name: string }> = await manager.query('PRAGMA table_info(history_deletion_entity)');
      if (!columns.some((column) => column.name === 'executionCleanup')) {
        await manager.query('ALTER TABLE history_deletion_entity ADD COLUMN executionCleanup text');
      }
    });
  }
}
