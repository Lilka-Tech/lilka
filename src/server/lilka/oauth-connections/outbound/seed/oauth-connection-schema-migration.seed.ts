import { Injectable, OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

@Injectable()
export class OAuthConnectionSchemaMigrationSeed implements OnModuleInit {
  constructor(private readonly dataSource: DataSource) {}

  async onModuleInit(): Promise<void> {
    // TypeORM's default naming strategy splits the leading OAuth acronym.
    const table = 'o_auth_connection_entity';
    const rows = (await this.dataSource.query(`PRAGMA table_info("${table}")`)) as Array<{ name: string; notnull: number }>;
    if (rows.length === 0) return;
    const columns = new Map(rows.map((row) => [row.name, row]));
    if (!columns.has('credentialSource')) {
      await this.dataSource.query(`ALTER TABLE "${table}" ADD COLUMN "credentialSource" varchar NOT NULL DEFAULT 'encrypted_tokens'`);
    }
    if (columns.get('accessToken')?.notnull || columns.get('refreshToken')?.notnull) {
      await runSerializedTransaction(this.dataSource, async (manager) => {
        await manager.query(`CREATE TABLE "${table}_copilot_migration" (
          "id" varchar PRIMARY KEY NOT NULL,
          "providerName" varchar NOT NULL,
          "accessToken" varchar,
          "refreshToken" varchar,
          "credentialSource" varchar NOT NULL DEFAULT 'encrypted_tokens',
          "idToken" varchar,
          "accountId" varchar,
          "tokenExpiresAt" datetime,
          "userEmail" varchar,
          "userName" varchar,
          "status" varchar NOT NULL DEFAULT 'connected',
          "createdAt" datetime NOT NULL DEFAULT (datetime('now')),
          "updatedAt" datetime NOT NULL DEFAULT (datetime('now'))
        )`);
        await manager.query(
          `INSERT INTO "${table}_copilot_migration" SELECT "id", "providerName", "accessToken", "refreshToken", "credentialSource", "idToken", "accountId", "tokenExpiresAt", "userEmail", "userName", "status", "createdAt", "updatedAt" FROM "${table}"`,
        );
        await manager.query(`DROP TABLE "${table}"`);
        await manager.query(`ALTER TABLE "${table}_copilot_migration" RENAME TO "${table}"`);
      });
    }
  }
}
