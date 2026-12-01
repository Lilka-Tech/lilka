import { expect, test } from 'bun:test';
import path from 'node:path';
import { SkillFileSyncService } from '@/server/lilka/skills/domain/services/skill-file-sync.service';
import { ensureSkillPackageRevisions, skillPackageRevision } from '@/server/lilka/skills/domain/services/skill-package-revision';
import { SkillFilesystemAdapter } from '@/server/lilka/skills/outbound/adapters/skill-filesystem.adapter';
import { SkillFileRepositoryAdapter } from '@/server/lilka/skills/outbound/adapters/skill-file.repository.adapter';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { SkillsRegistry } from '@/server/lilka/skills/outbound/adapters/skill.registry';
import { querySkillCatalogPage } from '@/server/lilka/skills/inbound/queries/query-skill-catalog-page';
import { createDataFixture } from './data-baseline';
const silent = { info() {}, debug() {}, warn() {} } as any;
test('D02 D03 metadata scope, stable pages, warm bootstrap avoids content hydration and raw writers invalidate revision', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw new Error('PRIVATE_HARNESS_REQUIRED');
  const f = await createDataFixture(path.join(process.env.LILKA_DATA_DIR, 'incremental-catalog'));
  try {
    const fs = new SkillFilesystemAdapter(silent);
    const sync = new SkillFileSyncService(silent, f.repository, new SkillFileRepositoryAdapter(f.db.getRepository(SkillFileEntity)), fs, f.db);
    const registry = new SkillsRegistry(
      silent,
      f.querySkills,
      {
        execute: async () => {
          throw new Error('NO_LEGACY_FIXTURE');
        },
      } as any,
      sync,
      f.db,
    );
    await registry.runBootstrap();
    f.metrics.reset();
    await registry.runBootstrap();
    expect(f.metrics.queries.filter((query) => /SELECT.*[.]"content"/i.test(query))).toHaveLength(0);
    expect(f.metrics.summary().writes).toBe(0);
    let cursor: string | null = null;
    const seen: string[] = [];
    do {
      const page = await querySkillCatalogPage(f.db, {
        cursor,
        limit: 2,
        projectId: f.projectId,
        includeGlobal: false,
      });
      for (const item of page.items) {
        expect(item.files).toBeUndefined();
        expect(item.originProjectId).toBe(f.projectId);
        expect(item.fileCount).toBeGreaterThan(0);
        seen.push(item.id);
      }
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen).toHaveLength(5);
    expect(new Set(seen).size).toBe(5);
    const skill = f.dataset.skills[0];
    const [file] = await f.db.query('SELECT id FROM skill_file_entity WHERE skillId=? ORDER BY id LIMIT 1', [skill.id]);
    const before = await skillPackageRevision(f.db, skill.id);
    await f.db.query('UPDATE skill_file_entity SET content=? WHERE id=?', ['changed fixture content', file.id]);
    expect(await skillPackageRevision(f.db, skill.id)).not.toBe(before);
    f.metrics.reset();
    await registry.runBootstrap();
    expect(f.metrics.queries.filter((query) => /SELECT.*[.]"content"/i.test(query)).length).toBeGreaterThan(0);
    f.metrics.reset();
    await registry.runBootstrap();
    expect(f.metrics.queries.filter((query) => /SELECT.*[.]"content"/i.test(query))).toHaveLength(0);
    await f.db.query('CREATE TABLE memory_skill_source_review(skill_id TEXT PRIMARY KEY)');
    await f.db.query('INSERT INTO memory_skill_source_review VALUES (?)', [skill.id]);
    await expect(
      sync.syncIncrementalToFilesystem({
        id: skill.id,
        name: skill.name,
        revision: (await skillPackageRevision(f.db, skill.id))!,
      }),
    ).rejects.toThrow('requires review');
    await f.db.query('DELETE FROM memory_skill_source_review');
    // Delete the owner under foreign-key enforcement: the file-delete trigger cannot resurrect its revision.
    await f.db.query('DELETE FROM skill_entity WHERE id=?', [skill.id]);
    expect(await skillPackageRevision(f.db, skill.id)).toBeUndefined();
    await ensureSkillPackageRevisions(f.db);
  } finally {
    await f.db.destroy();
  }
});

test('D03 initialization before source tables can be retried on the same datasource', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw new Error('PRIVATE_HARNESS_REQUIRED');
  const { initializeLilkaDataSource } = await import('@/server/lilka/bootstrap/initialize-lilka-data-source');
  const db = await initializeLilkaDataSource({
    type: 'sqlite',
    database: path.join(process.env.LILKA_DATA_DIR, 'revision-premigration.sqlite'),
    entities: [],
  });
  try {
    await ensureSkillPackageRevisions(db);
    await db.query('CREATE TABLE skill_entity(id TEXT PRIMARY KEY)');
    await db.query('CREATE TABLE skill_file_entity(id TEXT PRIMARY KEY,skillId TEXT,content TEXT,path TEXT)');
    await db.query("INSERT INTO skill_entity VALUES ('skill')");
    await ensureSkillPackageRevisions(db);
    const token = await skillPackageRevision(db, 'skill');
    expect(token).toMatch(/^[a-f0-9]{32}$/);
    await db.query("INSERT INTO skill_file_entity VALUES ('file','skill','body','SKILL.md')");
    expect(await skillPackageRevision(db, 'skill')).not.toBe(token);
  } finally {
    await db.destroy();
  }
});

test('D03 warm revision cache cannot bypass revoked source review or malformed bindings', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw new Error('PRIVATE_HARNESS_REQUIRED');
  const f = await createDataFixture(path.join(process.env.LILKA_DATA_DIR, 'revision-revoked'));
  try {
    const filesystem = new SkillFilesystemAdapter(silent);
    const sync = new SkillFileSyncService(
      silent,
      f.repository,
      new SkillFileRepositoryAdapter(f.db.getRepository(SkillFileEntity)),
      filesystem,
      f.db,
    );
    const registry = new SkillsRegistry(
      silent,
      f.querySkills,
      {
        execute: async () => {
          throw new Error('NO_LEGACY_FIXTURE');
        },
      } as any,
      sync,
      f.db,
    );
    await registry.runBootstrap();
    const skill = f.dataset.skills[0];
    const revision = (await skillPackageRevision(f.db, skill.id))!;
    const [metadata] = await f.db.query('SELECT id,name,originProjectId FROM skill_entity WHERE id=?', [skill.id]);
    expect(
      await filesystem.hasCurrentRevision(
        (await import('@/server/lilka/skills/domain/services/skill-storage-root')).skillStorageKey(metadata),
        revision,
      ),
    ).toBe(true);
    await f.db.query('CREATE TABLE memory_skill_source_review(skill_id TEXT PRIMARY KEY)');
    await f.db.query('INSERT INTO memory_skill_source_review VALUES (?)', [skill.id]);
    await expect(sync.syncIncrementalToFilesystem({ ...metadata, revision })).rejects.toThrow('requires review');
    const { reviewSkillMaterializationSources } = await import('@/server/lilka/skills/domain/services/skill-memory-source-guard');
    const review = await reviewSkillMaterializationSources(f.db, [skill.id]);
    expect(review.blocked.has(skill.id)).toBe(true);
    await expect(sync.syncIncrementalToFilesystem({ ...metadata, revision }, review)).rejects.toThrow('requires review');
    await f.db.query('DELETE FROM memory_skill_source_review');
    await f.db.query('CREATE TABLE skill_learning_sources(skill_id TEXT PRIMARY KEY,payload TEXT)');
    await f.db.query('INSERT INTO skill_learning_sources VALUES (?,?)', [skill.id, '{"invalid":"bindings"}']);
    const malformed = await reviewSkillMaterializationSources(f.db, [skill.id]);
    expect(malformed.blocked.has(skill.id)).toBe(true);
    await expect(sync.syncIncrementalToFilesystem({ ...metadata, revision }, malformed)).rejects.toThrow('requires review');
  } finally {
    await f.db.destroy();
  }
});
