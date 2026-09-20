import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

@Injectable()
export class CurationStageSchemaMigrationSeed  {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async runPostListenBootstrap(): Promise<void> {
    await runSerializedTransaction(this.db, async (manager) => {
      const columns: Array<{ name: string }> = await manager.query('PRAGMA table_info(step_entity)');
      if (columns.length && !columns.some((column) => column.name === 'curationStage')) {
        await manager.query('ALTER TABLE step_entity ADD COLUMN curationStage text');
      }
    });
  }
}
