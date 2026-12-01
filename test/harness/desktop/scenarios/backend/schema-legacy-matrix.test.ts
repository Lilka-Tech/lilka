import { Database } from 'bun:sqlite';
import { createHash } from 'node:crypto';
import { expect, test } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { initializeLilkaDataSource } from '@/server/lilka/bootstrap/initialize-lilka-data-source';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { SkillFileSyncService } from '@/server/lilka/skills/domain/services/skill-file-sync.service';
import { SkillsRegistry } from '@/server/lilka/skills/outbound/adapters/skill.registry';
import { SkillFileRepositoryAdapter } from '@/server/lilka/skills/outbound/adapters/skill-file.repository.adapter';
import { SkillFilesystemAdapter } from '@/server/lilka/skills/outbound/adapters/skill-filesystem.adapter';
import { makeStartupSkillsData } from '../../fixtures/datasets/startup-skills';
import {
  canonicalMigrationRows,
  loadLegacySchemaManifest,
  prepareStoppedAdditiveIndexFixture,
  readMigrationOracle,
} from '../../fixtures/schemas/legacy-index-fixture.mjs';
import { readStartupMetadata } from '../startup-reopen.mjs';
import { createDataFixture } from './data-baseline';

const snapshots = new URL('../../fixtures/schemas/legacy-20261021/', import.meta.url);
/** Independent expected evolution: only migration005's three nullable private
 * fields are appended. Existing raw/redacted values and every legacy column
 * remain part of the exact canonical hash; no redacted-to-raw backfill. */
function expectedAfterPrivateCanonicalColumns(db: Database) {
  const out: Record<string, {rows:number;sha256:string}> = {};
  for (const table of ['skill_file_entity','message_entity','response_part_batch_entity']) {
    const hash = createHash('sha256'); let rows = 0;
    for (const value of db.query(`SELECT * FROM "${table}" ORDER BY id`).iterate()) {
      const row = { ...value };
      if (table === 'response_part_batch_entity') {
        for (const column of ['canonicalBody','canonicalDigest','canonicalByteLength'])
          if (!Object.hasOwn(row,column)) row[column] = null;
      }
      hash.update(JSON.stringify(row)).update('\n'); rows++;
    }
    out[table] = {rows,sha256:hash.digest('hex')};
  }
  return out;
}

test('SC02 counted manifests keep deterministic100-file64000-character small profile without API-added extras', () => {
  const first = makeStartupSkillsData({ profile: 'small' }),
    again = makeStartupSkillsData({ profile: 'small' });
  expect(first.manifest).toMatchObject({ skillCount: 10, totalFiles: 100, contentCharacters: 64000, contentBytes: 64000 });
  expect(first.manifest.sha256).toBe(again.manifest.sha256);
  for (const skill of first.skills) {
    expect(skill.files.filter((file) => file.path === 'manifest.json')).toHaveLength(1);
    expect(JSON.parse(skill.files.find((file) => file.path === 'manifest.json')!.content).name).toBe(skill.name);
  }
});
test('SC35 archived source and minimal SQL snapshot bytes match their versioned provenance manifest', async () => {
  const manifest = await loadLegacySchemaManifest();
  expect(manifest.sourceFingerprint).toBe('909ab09d2a79c1a912785ffdc7203432a28dc4eca9811ccb6fa6e6774685f13f');
  expect(manifest.sources).toHaveLength(3);
  expect(manifest.variants).toHaveLength(4);
});
for (const variant of ['original-index-layout', 'partial-index-upgrade', 'already-indexed', 'incompatible-missing-context-column'])
  test(`SC35 actual migration/reopen matrix ${variant} without synchronize`, async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'lilka-SC35-'));
    const file = path.join(root, 'legacy.sqlite');
    let ds: any;
    try {
      const raw = new Database(file);
      raw.exec(await readFile(new URL(variant + '.sql', snapshots), 'utf8'));
      const before = canonicalMigrationRows(raw);
      let expectedAfter = expectedAfterPrivateCanonicalColumns(raw);
      raw.close();
      if (variant === 'incompatible-missing-context-column') {
        await expect(initializeLilkaDataSource({ type: 'sqlite', database: file, entities: [], synchronize: false })).rejects.toThrow();
        const repair = new Database(file);
        expect(canonicalMigrationRows(repair)).toEqual(before);
        repair.exec('ALTER TABLE message_entity ADD COLUMN contextExcluded boolean NOT NULL DEFAULT 0');
        repair.close();
        // Fresh connection avoids Bun's cached SELECT * shape from before ALTER.
        const repaired = new Database(file, {readonly:true});
        try { expectedAfter = expectedAfterPrivateCanonicalColumns(repaired); } finally { repaired.close(); }
      }
      ds = await initializeLilkaDataSource({ type: 'sqlite', database: file, entities: [], synchronize: false });
      await ds.destroy();
      ds = undefined;
      const once = await readMigrationOracle(file, root);
      expect(once.indexes.every((index) => index.present)).toBe(true);
      expect(once.migrations).toHaveLength(2);
      ds = await initializeLilkaDataSource({ type: 'sqlite', database: file, entities: [], synchronize: false });
      await ds.destroy();
      ds = undefined;
      const twice = await readMigrationOracle(file, root);
      expect(twice).toEqual(once);
      expect(twice.canonical).toEqual(expectedAfter);
      if (variant === 'original-index-layout') {
        const changed = new Database(file);
        try {
          expect(changed.query('SELECT canonicalBody,canonicalDigest,canonicalByteLength FROM response_part_batch_entity').all()).toEqual([{canonicalBody:null,canonicalDigest:null,canonicalByteLength:null}]);
          changed.exec("UPDATE response_part_batch_entity SET body='corrupted-redacted-body'");
          expect(canonicalMigrationRows(changed)).not.toEqual(expectedAfter);
          changed.exec("UPDATE response_part_batch_entity SET body='[]', canonicalBody='[]'");
          expect(canonicalMigrationRows(changed)).not.toEqual(expectedAfter);
        } finally { changed.close(); }
      }
      if (variant === 'incompatible-missing-context-column') {
        const verified = new Database(file, { readonly: true });
        try {
          expect(verified.query('SELECT id,content,contextExcluded FROM message_entity').all()).toEqual([
            { id: 'fixture-message', content: 'synthetic original message', contextExcluded: 0 },
          ]);
        } finally {
          verified.close();
        }
      }
    } finally {
      if (ds?.isInitialized) await ds.destroy();
      await rm(root, { recursive: true, force: true });
    }
  });
test('SC35 explicit stopped-app index downgrade leaves canonical rows intact, then actual product initializer restores indexes', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'lilka-SC35-downgrade-'));
  const file = path.join(root, 'fresh-private.sqlite');
  let ds: any;
  try {
    const raw = new Database(file);
    raw.exec(await readFile(new URL('already-indexed.sql', snapshots), 'utf8'));
    raw.exec('CREATE TABLE lilka_schema_migration(id varchar PRIMARY KEY,appliedAt datetime,metadata text)');
    raw.close();
    for (const variant of ['original-index-layout', 'partial-index-upgrade', 'already-indexed']) {
      const receipt = await prepareStoppedAdditiveIndexFixture({ databasePath: file, dataRoot: root, variant });
      expect(receipt.before).toEqual(receipt.after);
      expect(receipt.kind).toBe('additive-index-layout-only');
      const expectedDatabase = new Database(file, {readonly:true});
      let expectedAfter;
      try { expectedAfter = expectedAfterPrivateCanonicalColumns(expectedDatabase); } finally { expectedDatabase.close(); }
      ds = await initializeLilkaDataSource({ type: 'sqlite', database: file, entities: [], synchronize: false });
      await ds.destroy();
      ds = undefined;
      const oracle = await readMigrationOracle(file, root);
      expect(oracle.canonical).toEqual(expectedAfter);
      expect(oracle.indexes.every((index) => index.present)).toBe(true);
    }
  } finally {
    if (ds?.isInitialized) await ds.destroy();
    await rm(root, { recursive: true, force: true });
  }
});
test('SC02 metadata oracle rejects leaked content or cross-project metadata and traverses only bounded pages', async () => {
  let calls = 0;
  const client: any = {
    skillRouter: {
      querySkillCatalog: {
        query: async (input: any) => {
          calls++;
          expect(input.limit).toBe(100);
          return input.cursor
            ? { items: [{ id: 'b', originProjectId: 'project' }], nextCursor: null }
            : { items: [{ id: 'a', originProjectId: 'project' }], nextCursor: 'next' };
        },
      },
    },
  };
  expect(await readStartupMetadata(client, 'project', ['a', 'b'])).toMatchObject({ pages: 2, fixtureSkills: 2 });
  expect(calls).toBe(2);
  await expect(
    readStartupMetadata(
      { skillRouter: { querySkillCatalog: { query: async () => ({ items: [{ id: 'a', originProjectId: 'project', files: [] }], nextCursor: null }) } } },
      'project',
      ['a'],
    ),
  ).rejects.toThrow('HYDRATED');
  await expect(
    readStartupMetadata(
      { skillRouter: { querySkillCatalog: { query: async () => ({ items: [{ id: 'a', originProjectId: 'foreign' }], nextCursor: null }) } } },
      'project',
      ['a'],
    ),
  ).rejects.toThrow('SCOPE');
});

test('SC02 actual registry restores corrupted private project package and next unchanged bootstrap has no content reads/writes', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('PRIVATE_H01_REQUIRED');
  const f = await createDataFixture(path.join(process.env.LILKA_DATA_DIR, 'sc02-corruption-real'));
  try {
    const logger = { info() {}, debug() {}, warn() {} } as any;
    const filesystem = new SkillFilesystemAdapter(logger);
    const sync = new SkillFileSyncService(logger, f.repository, new SkillFileRepositoryAdapter(f.db.getRepository(SkillFileEntity)), filesystem, f.db);
    const registry = new SkillsRegistry(
      logger,
      f.querySkills,
      {
        execute: async () => {
          throw Error('UNEXPECTED_LEGACY_FILE_CREATION');
        },
      } as any,
      sync,
      f.db,
    );
    await registry.runBootstrap();
    const victim = f.dataset.skills[1];
    const expected = victim.files.find((file) => file.path === 'SKILL.md')!.content;
    const target = path.join(process.env.LILKA_DATA_DIR, 'skills', 'projects', f.projectId, victim.name, 'SKILL.md');
    expect(await readFile(target, 'utf8')).toBe(expected);
    const before = await f.db.query('SELECT id,path,content,skillId FROM skill_file_entity ORDER BY id');
    await writeFile(target, 'SC02_SYNTHETIC_CORRUPTION');
    await registry.runBootstrap();
    expect(await readFile(target, 'utf8')).toBe(expected);
    expect(await f.db.query('SELECT id,path,content,skillId FROM skill_file_entity ORDER BY id')).toEqual(before);
    f.metrics.reset();
    await registry.runBootstrap();
    expect(f.metrics.queries.filter((query) => /SELECT.*[.]"content"/i.test(query))).toHaveLength(0);
    expect(f.metrics.summary().writes).toBe(0);
  } finally {
    await f.db.destroy();
  }
});
