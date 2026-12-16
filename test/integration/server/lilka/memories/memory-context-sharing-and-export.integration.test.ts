import 'reflect-metadata';
import { describe, expect, it, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { HarnessCloudBundleService } from '@/server/lilka/harness/application/services/harness-cloud-bundle.service';
import type { HarnessLocationResolver } from '@/server/lilka/harness/application/services/harness-location-resolver.service';
import type { PortableHistoryBundleService } from '@/server/lilka/harness/history/portable-history-bundle.service';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryContextService } from '@/server/lilka/memories/domain/services/memory-context.service';
import { memoryResultObject } from '@/server/lilka/memories/domain/services/memory-result';
import type { NativeMemoryMigrationService } from '@/server/lilka/memories/domain/services/native-memory-migration.service';
import { NativeMemoryStoreService } from '@/server/lilka/memories/domain/services/native-memory-store.service';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { SkillGroupEntity } from '@/server/lilka/skills/domain/entities/skill-group.entity';
import { nativeMemoryFixture } from '../../../../shared/native-memory-fixture';

describe('Memory context toggle matrix', () => {
  it('N02/N04/N07 persists all principal toggle combinations and keeps hook retrieval private across an account switch', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'memory-toggle-matrix-'));
    const db = await new DataSource({
      type: 'sqlite',
      database: join(directory, 'memory.sqlite'),
      entities: [],
    }).initialize();
    try {
      const store = new NativeMemoryStoreService(db);
      const user = {
        backend: MemoryBackendKind.OPERATIONAL,
        scope: { type: MemoryStoreScopeType.USER, id: 'account-A' },
      };
      const project = { id: 'project-P', injectMemoryContext: true };
      const projectInput = {
        backend: MemoryBackendKind.OPERATIONAL,
        scope: { type: MemoryStoreScopeType.PROJECT, id: project.id },
        project,
      };
      await store.write(user, { path: 'memory.md', body: 'PRIVATE_A_MAIN' });
      await store.write(projectInput, { path: 'memory.md', body: 'PROJECT_P_MAIN' });
      await store.write(user, { path: 'facts/secondary.md', body: 'PRIVATE_A_SECONDARY' });
      await store.write(projectInput, { path: 'facts/secondary.md', body: 'PROJECT_P_SECONDARY' });
      let account = 'account-A';
      let changeDuringRead = false;
      const service = new MemoryContextService(
        store,
        { findOneBy: async () => project } as never,
        {
          execute: async () => ({
            id: 'local-install',
            activeAccountId: account,
          }),
        } as never,
        {
          migrate: async () => ({ conflicts: 0 }),
          principalConfiguration: async () => ({ pending: false }),
        } as never,
        undefined,
        {
          retrieve: async (input: typeof user) => {
            if (changeDuringRead && input.scope.type === MemoryStoreScopeType.USER) account = 'account-B';
            return {
              records: [await store.read(input, 'memory.md'), await store.read(input, 'facts/secondary.md')].filter(Boolean),
            };
          },
        } as never,
      );
      for (const userToggle of [false, true])
        for (const projectToggle of [false, true]) {
          await store.setInjection(user, userToggle);
          project.injectMemoryContext = projectToggle;
          const principal = await service.build({
            userProfileId: account,
            projectId: project.id,
          });
          expect(Boolean(principal.userMemory?.profile)).toBe(userToggle);
          expect(Boolean(principal.projectMemory?.profile)).toBe(projectToggle);
          const secondary = await service.build({
            userProfileId: account,
            projectId: project.id,
            retrieval: true,
          });
          expect(secondary.userMemory?.entries[0]?.content).toBe('PRIVATE_A_SECONDARY');
          expect(secondary.projectMemory?.entries[0]?.content).toBe('PROJECT_P_SECONDARY');
          expect(secondary.userMemory?.profile).toBeUndefined();
          expect(secondary.projectMemory?.profile).toBeUndefined();
        }
      changeDuringRead = true;
      const switched = await service.build({
        userProfileId: 'account-A',
        projectId: project.id,
        retrieval: true,
      });
      expect(switched.userMemory).toBeUndefined();
      expect(switched.warnings?.[0]?.reason).toContain('Active account changed');
      expect(switched.projectMemory).toBeUndefined();
      expect(switched.warnings).toEqual(expect.arrayContaining([expect.objectContaining({ scopeType: 'project', code: 'account-changed' })]));
      const next = await service.build({
        userProfileId: 'account-B',
        projectId: project.id,
        retrieval: true,
      });
      expect(next.userMemory).toBeUndefined();
      expect(JSON.stringify(next)).not.toContain('PRIVATE_A');
    } finally {
      await db.destroy();
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe('Native project memory sharing', () => {
  for (const initialized of [false, true]) {
    test(`native memory sharing with ${initialized ? 'existing' : 'fresh'} receiver preserves updates, deletion and conflicts`, async () => {
      const root = await mkdtemp(join(tmpdir(), 'lilka-memory-sharing-'));
      const workspace = join(root, 'workspace');
      await mkdir(workspace);
      const a = await nativeMemoryFixture(join(root, 'a.sqlite'));
      const b = await nativeMemoryFixture(join(root, 'b.sqlite'));
      const target = () => {
        const id = randomUUID();
        return {
          backend: MemoryBackendKind.OPERATIONAL,
          scope: { type: MemoryStoreScopeType.PROJECT, id },
          project: { id, localFolderPath: workspace, harnessSharingEnabled: true },
        };
      };
      const ta = target();
      const tb = target();
      try {
        if (initialized) await b.store.write(tb, { path: 'notes/from-b.md', body: 'B_STARTED_INDEPENDENTLY', expectedRevision: 0 });
        await a.store.write(ta, { path: 'notes/sharing.md', body: 'ORIGINAL', expectedRevision: 0 });
        await a.gateway.exportProjectMemory(ta);
        await b.gateway.importProjectMemory(tb);
        const original = await b.store.read(tb, 'notes/sharing.md');
        expect(original?.body).toBe('ORIGINAL');
        await b.store.write(tb, { path: 'notes/sharing.md', body: 'UPDATED', expectedRevision: original!.revision });
        await b.gateway.exportProjectMemory(tb);
        await a.gateway.importProjectMemory(ta);
        expect((await a.store.read(ta, 'notes/sharing.md'))?.body).toBe('UPDATED');
        if (initialized) expect((await a.store.read(ta, 'notes/from-b.md'))?.body).toBe('B_STARTED_INDEPENDENTLY');
        await a.store.remove(ta, { path: 'notes/sharing.md', expectedRevision: (await a.store.read(ta, 'notes/sharing.md'))!.revision });
        await a.gateway.exportProjectMemory(ta);
        await b.gateway.importProjectMemory(tb);
        expect(
          memoryResultObject(await b.gateway.callTool({ ...tb, access: ['read'], name: 'memory_read_page', args: { path: 'notes/sharing.md' } })).found,
        ).toBe(false);
        await a.store.write(ta, { path: 'notes/sharing.md', body: 'CONCURRENT_A', expectedRevision: 0 });
        await b.store.write(tb, { path: 'notes/sharing.md', body: 'CONCURRENT_B', expectedRevision: 0 });
        await a.gateway.exportProjectMemory(ta);
        await expect(b.gateway.exportProjectMemory(tb)).rejects.toThrow('reconciliation');
        expect((await b.projection.status(tb)).conflicts.length).toBeGreaterThan(0);
        expect((await a.store.read(ta, 'notes/sharing.md'))?.body).toBe('CONCURRENT_A');
        expect((await b.store.read(tb, 'notes/sharing.md'))?.body).toBe('CONCURRENT_B');
      } finally {
        await a.db.destroy();
        await b.db.destroy();
        await rm(root, { recursive: true, force: true });
      }
    });
  }
});

describe('Memory skill harness export guard', () => {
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
});
