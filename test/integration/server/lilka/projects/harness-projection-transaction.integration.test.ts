import { expect, it } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { HarnessProjectionRefreshService } from '@/server/lilka/harness/application/services/harness-projection-refresh.service';
import { HarnessEventJournal } from '@/server/lilka/harness/domain/services/harness-event-journal.service';
import { HarnessFilesystemStore } from '@/server/lilka/harness/domain/services/harness-filesystem.store';
import { HarnessManifestParser } from '@/server/lilka/harness/domain/services/harness-manifest-parser.service';
import { HarnessMigrationService } from '@/server/lilka/harness/domain/services/harness-migration.service';
import { HarnessSecurityService } from '@/server/lilka/harness/domain/services/harness-security.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { EMPTY_PROJECT_SNAPSHOT, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

it('projects only committed SQLite state into a temporary Git Harness and restores it after subscriber restart', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-projection-transaction-'));
  execFileSync('git', ['init', '-b', 'main'], { cwd: root, stdio: 'ignore' });
  const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [ProjectEntity], synchronize: true }).initialize();
  const repository = db.getRepository(ProjectEntity);
  const project = await repository.save({ name: 'Committed original', localFolderPath: root, harnessSharingEnabled: true, harnessAdoptionStatus: 'adopted' });
  const security = new HarnessSecurityService();
  const filesystem = new HarnessFilesystemStore(new HarnessManifestParser(security), security);
  const migration = new HarnessMigrationService(filesystem, new HarnessEventJournal(filesystem, security));
  const harnessRoot = join(root, '.lilka');
  const snapshots = {
    execute: async () =>
      ProjectSnapshotSchema.parse({
        ...EMPTY_PROJECT_SNAPSHOT,
        meta: { ...EMPTY_PROJECT_SNAPSHOT.meta, name: (await repository.findOneByOrFail({ id: project.id })).name },
      }),
  };
  const service = () =>
    new HarnessProjectionRefreshService(
      { findAll: () => repository.find(), findById: (id: string) => repository.findOneBy({ id: id as never }) } as never,
      snapshots as never,
      filesystem,
      { resolveForProject: () => ({ harnessRoot }) } as never,
      migration,
      db,
      { warn: () => undefined } as never,
    );
  let refresh = service();
  const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  async function waitName(name: string) {
    for (let i = 0; i < 100; i++) {
      if ((await filesystem.readManifest(harnessRoot)).project.name === name) return;
      await delay(20);
    }
    throw new Error(`Missing committed projection ${name}`);
  }
  try {
    await migration.migrateV4(harnessRoot, await snapshots.execute(), project.id);
    refresh.onApplicationBootstrap();
    await delay(100);
    const runner = db.createQueryRunner();
    await runner.startTransaction();
    try {
      await runner.manager.getRepository(ProjectEntity).update(project.id, { name: 'UNCOMMITTED_PRIVATE_QA' });
      await delay(500);
      expect((await filesystem.readManifest(harnessRoot)).project.name).toBe('Committed original');
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
    }
    await delay(400);
    expect((await filesystem.readManifest(harnessRoot)).project.name).toBe('Committed original');
    const originalSnapshot = snapshots.execute;
    snapshots.execute = async () => {
      snapshots.execute = originalSnapshot;
      const overlapping = db.createQueryRunner();
      await overlapping.startTransaction();
      try {
        await overlapping.manager.getRepository(ProjectEntity).update(project.id, { name: 'TRANSIENT_DURING_SNAPSHOT' });
        return await originalSnapshot();
      } finally {
        await overlapping.rollbackTransaction();
        await overlapping.release();
      }
    };
    await refresh.refresh();
    expect((await filesystem.readManifest(harnessRoot)).project.name).toBe('Committed original');
    await repository.save({ id: project.id, name: 'Committed next' });
    await waitName('Committed next');
    refresh.onApplicationShutdown();
    await repository.update(project.id, { name: 'Committed offline' });
    await delay(400);
    expect((await filesystem.readManifest(harnessRoot)).project.name).toBe('Committed next');
    refresh = service();
    refresh.onApplicationBootstrap();
    await waitName('Committed offline');
    expect(() => execFileSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: root, stdio: 'ignore' })).toThrow();
  } finally {
    refresh.onApplicationShutdown();
    await delay(30);
    await db.destroy();
    await rm(root, { recursive: true, force: true });
  }
}, 15_000);
