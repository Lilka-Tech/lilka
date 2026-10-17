import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

/** Expand-only migration: legacy cron rows keep their previous behavior. */
@Injectable()
export class TriggerScheduledAtMigrationSeed implements OnModuleInit {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}
  async onModuleInit(): Promise<void> {
    const columns = (await this.dataSource.query('PRAGMA table_info("trigger_entity")')) as Array<{ name: string }>;
    for (const field of ['scheduledAt', 'oneShotClaimedAt']) {
      if (columns.length && !columns.some(({ name }) => name === field)) {
        await this.dataSource.query(`ALTER TABLE "trigger_entity" ADD COLUMN "${field}" varchar`);
      }
    }
  }
}
