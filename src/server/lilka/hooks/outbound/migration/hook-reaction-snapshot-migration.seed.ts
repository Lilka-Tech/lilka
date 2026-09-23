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
      // Existing databases predating the durable reactions feature never received the
      // table from `synchronize` (reserved for brand-new local stores), so create it here.
      await manager.query(
        `CREATE TABLE IF NOT EXISTS "hook_reaction_dispatch_entity" ("id" varchar PRIMARY KEY NOT NULL, "hookExecutionId" varchar NOT NULL, "actionId" varchar NOT NULL, "actionSnapshot" text, "status" varchar NOT NULL DEFAULT ('pending'), "attempt" integer NOT NULL DEFAULT (0), "claimedBy" varchar, "claimedAt" datetime, "failureCode" varchar, "createdAt" datetime NOT NULL DEFAULT (datetime('now')), "updatedAt" datetime NOT NULL DEFAULT (datetime('now')))`,
      );
      await manager.query('CREATE UNIQUE INDEX IF NOT EXISTS "UQ_hook_reaction_identity" ON "hook_reaction_dispatch_entity" ("hookExecutionId", "actionId")');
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
