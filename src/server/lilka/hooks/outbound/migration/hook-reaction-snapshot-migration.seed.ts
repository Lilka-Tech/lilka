import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export const HOOK_REACTION_SNAPSHOT_MIGRATION_ID = '202609230001-hook-reaction-snapshot';

/** Existing SQLite stores are not synchronized on startup. */
@Injectable()
export class HookReactionSnapshotMigrationSeed implements OnModuleInit {
  private prepared?: Promise<void>;
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async onModuleInit(): Promise<void> {
    await this.run();
  }

  run(): Promise<void> {
    this.prepared ??= runSerializedTransaction(this.db, async (manager) => {
      const columns = (await manager.query('PRAGMA table_info("hook_reaction_dispatch_entity")')) as Array<{ name: string }>;
      if (!columns.some((column) => column.name === 'actionSnapshot')) {
        await manager.query('ALTER TABLE "hook_reaction_dispatch_entity" ADD COLUMN "actionSnapshot" text');
      }
    }).catch((error: unknown) => {
      this.prepared = undefined;
      throw error;
    });
    return this.prepared;
  }
}
