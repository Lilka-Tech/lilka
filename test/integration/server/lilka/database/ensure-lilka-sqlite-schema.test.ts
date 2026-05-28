import { afterEach, describe, expect, it } from 'bun:test';
import * as crypto from 'node:crypto';
import { unlink } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { DataSource } from 'typeorm';
import { ensureLilkaSqliteSchema } from '@/server/lilka/database/ensure-lilka-sqlite-schema';

interface TableInfoRow {
  cid: number;
  name: string;
  type: string;
  notnull: number;
  dflt_value: string | null;
  pk: number;
}

interface SqliteMasterRow {
  type: string;
  name: string;
  tbl_name: string;
  sql: string;
}

interface IndexListRow {
  seq: number;
  name: string;
  unique: number;
  origin: string;
  partial: number;
}

interface IndexInfoRow {
  seqno: number;
  cid: number;
  name: string;
}

function makeTempDbPath(): string {
  return path.join(os.tmpdir(), `lilka-test-migration-${crypto.randomUUID()}.db`);
}

async function createVerificationDataSource(dbPath: string): Promise<DataSource> {
  const ds = new DataSource({
    type: 'sqlite',
    database: dbPath,
    entities: [],
    synchronize: false,
    logging: false,
  });
  await ds.initialize();
  return ds;
}

async function safeUnlink(filePath: string): Promise<void> {
  try {
    await unlink(filePath);
  } catch {
    // file may not exist, ignore
  }
}

describe('ensureLilkaSqliteSchema — migration smoke tests', () => {
  const tempFiles: string[] = [];

  afterEach(async () => {
    for (const f of tempFiles) {
      await safeUnlink(f);
    }
    tempFiles.length = 0;
  });

  it('should add visibility, ownerId, inviteCode columns to project_entity', async () => {
    const dbPath = makeTempDbPath();
    tempFiles.push(dbPath);

    await ensureLilkaSqliteSchema(dbPath);

    const ds = await createVerificationDataSource(dbPath);
    try {
      const columns = (await ds.query('PRAGMA table_info("project_entity")')) as TableInfoRow[];
      const columnNames = columns.map((c) => c.name);

      expect(columnNames).toContain('visibility');
      expect(columnNames).toContain('ownerId');
      expect(columnNames).toContain('inviteCode');

      // Verify visibility has correct default
      const visibilityCol = columns.find((c) => c.name === 'visibility');
      expect(visibilityCol).toBeDefined();
      expect(visibilityCol!.dflt_value).toBe("'private'");
      expect(visibilityCol!.notnull).toBe(1);

      // ownerId and inviteCode should be nullable
      const ownerIdCol = columns.find((c) => c.name === 'ownerId');
      expect(ownerIdCol).toBeDefined();
      expect(ownerIdCol!.notnull).toBe(0);

      const inviteCodeCol = columns.find((c) => c.name === 'inviteCode');
      expect(inviteCodeCol).toBeDefined();
      expect(inviteCodeCol!.notnull).toBe(0);
    } finally {
      await ds.destroy();
    }
  });

  it('should create project_member_entity table with unique index on (projectId, userId)', async () => {
    const dbPath = makeTempDbPath();
    tempFiles.push(dbPath);

    await ensureLilkaSqliteSchema(dbPath);

    const ds = await createVerificationDataSource(dbPath);
    try {
      // Verify table exists
      const tables = (await ds.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'project_member_entity'")) as SqliteMasterRow[];
      expect(tables.length).toBe(1);

      // Verify columns
      const columns = (await ds.query('PRAGMA table_info("project_member_entity")')) as TableInfoRow[];
      const columnNames = columns.map((c) => c.name);
      expect(columnNames).toContain('id');
      expect(columnNames).toContain('projectId');
      expect(columnNames).toContain('userId');
      expect(columnNames).toContain('role');
      expect(columnNames).toContain('joinedAt');

      // Verify role default
      const roleCol = columns.find((c) => c.name === 'role');
      expect(roleCol).toBeDefined();
      expect(roleCol!.dflt_value).toBe("'editor'");

      // Verify unique index on (projectId, userId)
      const indexes = (await ds.query('PRAGMA index_list("project_member_entity")')) as IndexListRow[];
      const uniqueIndexes = indexes.filter((idx) => idx.unique === 1);
      expect(uniqueIndexes.length).toBeGreaterThanOrEqual(1);

      // Find the unique index that covers projectId and userId
      let foundCompositeIndex = false;
      for (const idx of uniqueIndexes) {
        const indexColumns = (await ds.query(`PRAGMA index_info("${idx.name}")`)) as IndexInfoRow[];
        const indexColNames = indexColumns.map((c) => c.name);
        if (indexColNames.includes('projectId') && indexColNames.includes('userId')) {
          foundCompositeIndex = true;
          break;
        }
      }
      expect(foundCompositeIndex).toBe(true);
    } finally {
      await ds.destroy();
    }
  });

  it('should create project_asset_entity table with unique index on (projectId, assetType, assetId)', async () => {
    const dbPath = makeTempDbPath();
    tempFiles.push(dbPath);

    await ensureLilkaSqliteSchema(dbPath);

    const ds = await createVerificationDataSource(dbPath);
    try {
      // Verify table exists
      const tables = (await ds.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'project_asset_entity'")) as SqliteMasterRow[];
      expect(tables.length).toBe(1);

      // Verify columns
      const columns = (await ds.query('PRAGMA table_info("project_asset_entity")')) as TableInfoRow[];
      const columnNames = columns.map((c) => c.name);
      expect(columnNames).toContain('id');
      expect(columnNames).toContain('projectId');
      expect(columnNames).toContain('assetType');
      expect(columnNames).toContain('assetId');
      expect(columnNames).toContain('origin');
      expect(columnNames).toContain('sourceListingId');
      expect(columnNames).toContain('addedById');
      expect(columnNames).toContain('createdAt');
      expect(columnNames).toContain('updatedAt');

      // Verify origin default
      const originCol = columns.find((c) => c.name === 'origin');
      expect(originCol).toBeDefined();
      expect(originCol!.dflt_value).toBe("'local'");

      // Verify unique index on (projectId, assetType, assetId)
      const indexes = (await ds.query('PRAGMA index_list("project_asset_entity")')) as IndexListRow[];
      const uniqueIndexes = indexes.filter((idx) => idx.unique === 1);
      expect(uniqueIndexes.length).toBeGreaterThanOrEqual(1);

      let foundCompositeIndex = false;
      for (const idx of uniqueIndexes) {
        const indexColumns = (await ds.query(`PRAGMA index_info("${idx.name}")`)) as IndexInfoRow[];
        const indexColNames = indexColumns.map((c) => c.name);
        if (indexColNames.includes('projectId') && indexColNames.includes('assetType') && indexColNames.includes('assetId')) {
          foundCompositeIndex = true;
          break;
        }
      }
      expect(foundCompositeIndex).toBe(true);
    } finally {
      await ds.destroy();
    }
  });

  it('should create filesystem snapshot tables with blob content support', async () => {
    const dbPath = makeTempDbPath();
    tempFiles.push(dbPath);

    await ensureLilkaSqliteSchema(dbPath);

    const ds = await createVerificationDataSource(dbPath);
    try {
      const snapshotTables = (await ds.query(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'filesystem_snapshot_entity'",
      )) as SqliteMasterRow[];
      const entryTables = (await ds.query(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'filesystem_snapshot_entry_entity'",
      )) as SqliteMasterRow[];

      expect(snapshotTables.length).toBe(1);
      expect(entryTables.length).toBe(1);

      const entryColumns = (await ds.query('PRAGMA table_info("filesystem_snapshot_entry_entity")')) as TableInfoRow[];
      const contentColumn = entryColumns.find((column) => column.name === 'content');

      expect(contentColumn).toBeDefined();
      expect(contentColumn!.type.toLowerCase()).toBe('blob');

      const indexes = (await ds.query('PRAGMA index_list("filesystem_snapshot_entry_entity")')) as IndexListRow[];
      expect(indexes.some((index) => index.name === 'IDX_filesystem_snapshot_entry_snapshot')).toBe(true);
      expect(indexes.some((index) => index.name === 'IDX_filesystem_snapshot_entry_path')).toBe(true);
    } finally {
      await ds.destroy();
    }
  });

  it('should be idempotent — running migration twice without errors', async () => {
    const dbPath = makeTempDbPath();
    tempFiles.push(dbPath);

    // First run
    await ensureLilkaSqliteSchema(dbPath);

    // Second run — should not throw
    await ensureLilkaSqliteSchema(dbPath);

    // Verify the schema is still correct after double run
    const ds = await createVerificationDataSource(dbPath);
    try {
      const projectColumns = (await ds.query('PRAGMA table_info("project_entity")')) as TableInfoRow[];
      const projectColNames = projectColumns.map((c) => c.name);
      expect(projectColNames).toContain('visibility');
      expect(projectColNames).toContain('ownerId');
      expect(projectColNames).toContain('inviteCode');

      const memberTables = (await ds.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'project_member_entity'")) as SqliteMasterRow[];
      expect(memberTables.length).toBe(1);

      const assetTables = (await ds.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'project_asset_entity'")) as SqliteMasterRow[];
      expect(assetTables.length).toBe(1);
    } finally {
      await ds.destroy();
    }
  });
});
