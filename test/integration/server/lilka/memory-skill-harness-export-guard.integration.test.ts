import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { HarnessCloudBundleService } from '@/server/lilka/harness/application/services/harness-cloud-bundle.service';
import type { HarnessLocationResolver } from '@/server/lilka/harness/application/services/harness-location-resolver.service';
import type { PortableHistoryBundleService } from '@/server/lilka/harness/history/portable-history-bundle.service';
import type { NativeMemoryMigrationService } from '@/server/lilka/memories/domain/services/native-memory-migration.service';

it('blocks Harness export before filesystem reads when a skill has deleted supporting evidence, limited to the affected project', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [] }).initialize();
  try {
    await db.query('CREATE TABLE memory_skill_source_review (skill_id TEXT PRIMARY KEY, project_id TEXT NOT NULL)');
    await db.query('INSERT INTO memory_skill_source_review VALUES (?,?)', ['skill-a', 'project-a']);
    let reads = 0;
    const resolver = {
      resolvePortable: async () => {
        reads++;
        throw new Error('filesystem reached');
      },
    };
    const bundles = new HarnessCloudBundleService(
      resolver as unknown as HarnessLocationResolver,
      {} as PortableHistoryBundleService,
      {} as NativeMemoryMigrationService,
      db,
    );
    await expect(bundles.packProjectHarness('project-a')).rejects.toThrow('supporting source deletion');
    expect(reads).toBe(0);
    await expect(bundles.packProjectHarness('project-b')).rejects.toThrow('filesystem reached');
    expect(reads).toBe(1);
    await db.query('DELETE FROM memory_skill_source_review WHERE project_id=?', ['project-a']);
    await expect(bundles.packProjectHarness('project-a')).rejects.toThrow('filesystem reached');
    expect(reads).toBe(2);
  } finally {
    await db.destroy();
  }
});

it('blocks cached learned skill export after source revocation before packaging or filesystem access', async () => {
  const { SkillEntity } = await import('@/server/lilka/skills/domain/entities/skill.entity');
  const { SkillFileEntity } = await import('@/server/lilka/skills/domain/entities/skill-file.entity');
  const { SkillGroupEntity } = await import('@/server/lilka/skills/domain/entities/skill-group.entity');
  const { HistorySourceEntity } = await import('@/server/lilka/memories/domain/entities/history-source.entity');
  const { mkdtemp, mkdir, writeFile, readFile, rm } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const root = await mkdtemp(join(tmpdir(), 'lilka-cached-learned-export-'));
  const db = await new DataSource({
    type: 'sqlite',
    database: join(root, 'state.sqlite'),
    entities: [SkillEntity, SkillFileEntity, SkillGroupEntity, HistorySourceEntity],
    synchronize: true,
  }).initialize();
  try {
    const skill = await db.manager.save(
      SkillEntity,
      db.manager.create(SkillEntity, { name: 'CDS verification', description: 'Cached procedure', originProjectId: 'project-a' }),
    );
    const source = await db.manager.save(
      HistorySourceEntity,
      db.manager.create(HistorySourceEntity, {
        principalId: 'account-a',
        deviceId: 'fixture',
        sourceKey: 'source-1',
        kind: 'conversation',
        projectId: 'project-a',
        policyVersion: 1,
        hash: 'reviewed-hash',
        observedAt: new Date(),
        localDate: '2026-10-05',
        textPath: 'synthetic-only',
        byteSize: 1,
        state: 'available',
      }),
    );
    await db.query('CREATE TABLE skill_learning_sources (skill_id TEXT PRIMARY KEY,payload TEXT NOT NULL)');
    await db.query('INSERT INTO skill_learning_sources VALUES (?,?)', [
      skill.id,
      JSON.stringify([{ id: source.id, hash: source.hash, principalId: 'account-a', projectId: 'project-a' }]),
    ]);
    await mkdir(join(root, 'skills'), { recursive: true });
    await writeFile(join(root, 'skills/SKILL.md'), 'Old cached learned procedure');
    await db.manager.update(HistorySourceEntity, source.id, { state: 'deleted' });
    let reads = 0;
    const resolver = {
      resolvePortable: async () => {
        reads++;
        throw new Error('filesystem reached');
      },
    };
    const bundles = new HarnessCloudBundleService(resolver as never, {} as never, {} as never, db);
    await expect(bundles.packProjectHarness('project-a')).rejects.toThrow('supporting source deletion');
    expect(reads).toBe(0);
    expect(await readFile(join(root, 'skills/SKILL.md'), 'utf8')).toBe('Old cached learned procedure');
    await expect(bundles.packProjectHarness('project-b')).rejects.toThrow('filesystem reached');
    expect(reads).toBe(1);
  } finally {
    await db.destroy();
    await rm(root, { recursive: true, force: true });
  }
});
