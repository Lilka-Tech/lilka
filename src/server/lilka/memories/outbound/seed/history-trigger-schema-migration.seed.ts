import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

@Injectable()
export class HistoryTriggerSchemaMigrationSeed implements OnApplicationBootstrap {
  constructor(@InjectDataSource() private readonly db: DataSource) {}
  async onApplicationBootstrap(): Promise<void> {
    await runSerializedTransaction(this.db, async (manager) => {
      const columns: Array<{ name: string }> = await manager.query('PRAGMA table_info(trigger_entity)');
      if (!columns.length) return;
      if (!columns.some((column) => column.name === 'historySettingId')) await manager.query('ALTER TABLE trigger_entity ADD COLUMN historySettingId varchar');
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS IDX_trigger_history_setting ON trigger_entity(historySettingId)');
    });
  }
}
