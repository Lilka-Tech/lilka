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
      resolve: async () => {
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
