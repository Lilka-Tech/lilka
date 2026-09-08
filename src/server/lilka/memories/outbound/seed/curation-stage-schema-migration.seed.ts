import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

@Injectable()
export class CurationStageSchemaMigrationSeed implements OnApplicationBootstrap {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async onApplicationBootstrap(): Promise<void> {
    await runSerializedTransaction(this.db, async (manager) => {
      const columns: Array<{ name: string }> = await manager.query('PRAGMA table_info(step_entity)');
      if (columns.length && !columns.some((column) => column.name === 'curationStage')) {
        await manager.query('ALTER TABLE step_entity ADD COLUMN curationStage text');
      }
    });
  }
}
