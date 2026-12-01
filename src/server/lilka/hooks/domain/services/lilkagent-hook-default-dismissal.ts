import { randomUUID } from 'node:crypto';
import type { DataSource, EntityManager } from 'typeorm';

export const LILKAGENT_DEFAULT_DISMISSED_CODE = 'LILKAGENT_DEFAULT_DISMISSED';

export function isLilkagentDefaultMigrationSource(migrationSource: { kind: string; id: string } | null | undefined): migrationSource is {
  kind: string;
  id: string;
} {
  return Boolean(migrationSource?.kind.startsWith('lilkagent-'));
}

type QueryRunner = DataSource | EntityManager;

export async function ensureLilkagentDismissalSchema(runner: QueryRunner): Promise<void> {
  await runner.query(
    `CREATE TABLE IF NOT EXISTS "hook_migration_diagnostic_entity" ("id" varchar PRIMARY KEY NOT NULL, "sourceKind" varchar NOT NULL, "sourceId" varchar NOT NULL, "code" varchar NOT NULL, "ownerId" varchar)`,
  );
  await runner.query(
    `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_hook_migration_diagnostic_source" ON "hook_migration_diagnostic_entity" ("sourceKind", "sourceId")`,
  );
}

export async function recordLilkagentDefaultDismissal(
  runner: QueryRunner,
  migrationSource: { kind: string; id: string },
  ownerId: string | null,
): Promise<void> {
  await ensureLilkagentDismissalSchema(runner);
  await runner.query(
    `INSERT INTO "hook_migration_diagnostic_entity" ("id", "sourceKind", "sourceId", "code", "ownerId")
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT("sourceKind", "sourceId") DO UPDATE SET "code" = excluded."code", "ownerId" = excluded."ownerId"`,
    [randomUUID(), migrationSource.kind, migrationSource.id, LILKAGENT_DEFAULT_DISMISSED_CODE, ownerId],
  );
}

export async function isLilkagentDefaultDismissed(runner: QueryRunner, sourceKind: string, sourceId: string): Promise<boolean> {
  await ensureLilkagentDismissalSchema(runner);
  const rows = (await runner.query(`SELECT 1 AS ok FROM "hook_migration_diagnostic_entity" WHERE "sourceKind" = ? AND "sourceId" = ? AND "code" = ? LIMIT 1`, [
    sourceKind,
    sourceId,
    LILKAGENT_DEFAULT_DISMISSED_CODE,
  ])) as Array<{ ok: number }>;
  return rows.length > 0;
}
