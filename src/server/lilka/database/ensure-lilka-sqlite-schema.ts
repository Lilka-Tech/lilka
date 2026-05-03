import { mkdir } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { DataSource } from 'typeorm';
import { DEFAULT_CODE_HIDDEN_FILE_PATTERNS } from '@/server/shared/schemas/appearance-schemas';

export const LILKA_SQLITE_DB_PATH = path.join(os.homedir(), '.lilka', 'lilka.db');

const APPEARANCE_PREFERENCE_TABLE = 'appearance_preference_entity';
const CONVERSATION_TABLE = 'conversation_entity';
const PROJECT_TABLE = 'project_entity';

interface SqliteTableInfoRow {
  name: string;
}

interface SqliteTableRow {
  name: string;
}

function sqlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

async function tableExists(dataSource: DataSource, tableName: string): Promise<boolean> {
  const rows = (await dataSource.query('SELECT name FROM sqlite_master WHERE type = ? AND name = ?', ['table', tableName])) as SqliteTableRow[];
  return rows.length > 0;
}

async function ensureAppearancePreferenceColumns(dataSource: DataSource): Promise<void> {
  if (!(await tableExists(dataSource, APPEARANCE_PREFERENCE_TABLE))) return;

  const columns = (await dataSource.query(`PRAGMA table_info("${APPEARANCE_PREFERENCE_TABLE}")`)) as SqliteTableInfoRow[];
  const columnNames = new Set(columns.map((column) => column.name));
  const defaultHiddenPatterns = DEFAULT_CODE_HIDDEN_FILE_PATTERNS.join(',');

  const additions = [
    {
      name: 'codeHideConfiguredFiles',
      sql: `ALTER TABLE "${APPEARANCE_PREFERENCE_TABLE}" ADD COLUMN "codeHideConfiguredFiles" boolean NOT NULL DEFAULT (1)`,
    },
    {
      name: 'codeShowGitIgnoredFiles',
      sql: `ALTER TABLE "${APPEARANCE_PREFERENCE_TABLE}" ADD COLUMN "codeShowGitIgnoredFiles" boolean NOT NULL DEFAULT (0)`,
    },
    {
      name: 'codeHiddenFilePatterns',
      sql: `ALTER TABLE "${APPEARANCE_PREFERENCE_TABLE}" ADD COLUMN "codeHiddenFilePatterns" varchar NOT NULL DEFAULT ${sqlString(defaultHiddenPatterns)}`,
    },
  ];

  for (const addition of additions) {
    if (!columnNames.has(addition.name)) await dataSource.query(addition.sql);
  }
}

async function ensureConversationColumns(dataSource: DataSource): Promise<void> {
  if (!(await tableExists(dataSource, CONVERSATION_TABLE))) return;

  const columns = (await dataSource.query(`PRAGMA table_info("${CONVERSATION_TABLE}")`)) as SqliteTableInfoRow[];
  const columnNames = new Set(columns.map((column) => column.name));

  if (!columnNames.has('projectId')) {
    await dataSource.query(`ALTER TABLE "${CONVERSATION_TABLE}" ADD COLUMN "projectId" varchar`);
  }
}

async function ensureProjectTable(dataSource: DataSource): Promise<void> {
  if (!(await tableExists(dataSource, PROJECT_TABLE))) {
    await dataSource.query(`
      CREATE TABLE "${PROJECT_TABLE}" (
        "id" varchar PRIMARY KEY NOT NULL,
        "name" varchar NOT NULL,
        "emoji" varchar,
        "description" text,
        "linkedAgencyId" varchar,
        "linkedAgentId" varchar,
        "linkedAgentIds" text,
        "linkedAgencyIds" text,
        "createdAt" datetime NOT NULL DEFAULT (datetime('now')),
        "updatedAt" datetime NOT NULL DEFAULT (datetime('now'))
      )
    `);
    return;
  }

  const columns = (await dataSource.query(`PRAGMA table_info("${PROJECT_TABLE}")`)) as SqliteTableInfoRow[];
  const columnNames = new Set(columns.map((column) => column.name));
  const additions = [
    { name: 'linkedAgencyId', sql: `ALTER TABLE "${PROJECT_TABLE}" ADD COLUMN "linkedAgencyId" varchar` },
    { name: 'linkedAgentId', sql: `ALTER TABLE "${PROJECT_TABLE}" ADD COLUMN "linkedAgentId" varchar` },
    { name: 'linkedAgentIds', sql: `ALTER TABLE "${PROJECT_TABLE}" ADD COLUMN "linkedAgentIds" text` },
    { name: 'linkedAgencyIds', sql: `ALTER TABLE "${PROJECT_TABLE}" ADD COLUMN "linkedAgencyIds" text` },
  ];

  for (const addition of additions) {
    if (!columnNames.has(addition.name)) await dataSource.query(addition.sql);
  }
}

async function ensureProjectCollaborationColumns(dataSource: DataSource): Promise<void> {
  if (!(await tableExists(dataSource, PROJECT_TABLE))) return;

  const columns = (await dataSource.query(`PRAGMA table_info("${PROJECT_TABLE}")`)) as SqliteTableInfoRow[];
  const columnNames = new Set(columns.map((column) => column.name));

  const additions = [
    { name: 'visibility', sql: `ALTER TABLE "${PROJECT_TABLE}" ADD COLUMN "visibility" varchar NOT NULL DEFAULT 'private'` },
    { name: 'ownerId', sql: `ALTER TABLE "${PROJECT_TABLE}" ADD COLUMN "ownerId" varchar` },
    { name: 'inviteCode', sql: `ALTER TABLE "${PROJECT_TABLE}" ADD COLUMN "inviteCode" varchar` },
  ];

  for (const addition of additions) {
    if (!columnNames.has(addition.name)) await dataSource.query(addition.sql);
  }
}

async function ensureProjectMemberTable(dataSource: DataSource): Promise<void> {
  if (await tableExists(dataSource, 'project_member_entity')) return;
  await dataSource.query(`
    CREATE TABLE "project_member_entity" (
      "id" varchar PRIMARY KEY NOT NULL,
      "projectId" varchar NOT NULL,
      "userId" varchar NOT NULL,
      "role" varchar NOT NULL DEFAULT 'editor',
      "joinedAt" datetime NOT NULL DEFAULT (datetime('now')),
      UNIQUE("projectId", "userId")
    )
  `);
}

async function ensureProjectAssetTable(dataSource: DataSource): Promise<void> {
  if (await tableExists(dataSource, 'project_asset_entity')) return;
  await dataSource.query(`
    CREATE TABLE "project_asset_entity" (
      "id" varchar PRIMARY KEY NOT NULL,
      "projectId" varchar NOT NULL,
      "assetType" varchar NOT NULL,
      "assetId" varchar NOT NULL,
      "origin" varchar NOT NULL DEFAULT 'local',
      "sourceListingId" varchar,
      "addedById" varchar,
      "createdAt" datetime NOT NULL DEFAULT (datetime('now')),
      "updatedAt" datetime NOT NULL DEFAULT (datetime('now')),
      UNIQUE("projectId", "assetType", "assetId")
    )
  `);
}

export async function ensureLilkaSqliteSchema(database = LILKA_SQLITE_DB_PATH): Promise<void> {
  await mkdir(path.dirname(database), { recursive: true });
  const dataSource = new DataSource({
    type: 'sqlite',
    database,
    entities: [],
    synchronize: false,
    logging: false,
  });

  await dataSource.initialize();
  try {
    await ensureAppearancePreferenceColumns(dataSource);
    await ensureConversationColumns(dataSource);
    await ensureProjectTable(dataSource);
    await ensureProjectCollaborationColumns(dataSource);
    await ensureProjectMemberTable(dataSource);
    await ensureProjectAssetTable(dataSource);
  } finally {
    await dataSource.destroy();
  }
}
