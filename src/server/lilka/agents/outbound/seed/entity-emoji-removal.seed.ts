import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

@Injectable()
export class EntityEmojiRemovalSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}
  async onModuleInit(): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      for (const table of ['agent_entity', 'agency_entity'] as const) {
        const columns: Array<{ name: string }> = await manager.query(`PRAGMA table_info("${table}")`);
        if (columns.some((column) => column.name === 'emoji')) await manager.query(`ALTER TABLE "${table}" DROP COLUMN "emoji"`);
      }
    });
  }
}
