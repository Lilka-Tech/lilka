import 'reflect-metadata';
import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DataSource } from 'typeorm';
import { MarketplaceInstallationEntity } from '@/server/lilka/marketplace-catalog/domain/marketplace-installation.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { SkillGroupEntity } from '@/server/lilka/skills/domain/entities/skill-group.entity';
import { SkillFileSyncService } from '@/server/lilka/skills/domain/services/skill-file-sync.service';
import { skillPackageVersion } from '@/server/lilka/skills/domain/services/skill-learning-package';
import { SkillMutationService } from '@/server/lilka/skills/domain/services/skill-mutation.service';
import { skillPackageRevision } from '@/server/lilka/skills/domain/services/skill-package-revision';
import { skillStorageKey } from '@/server/lilka/skills/domain/services/skill-storage-root';
import { SkillsRegistry } from '@/server/lilka/skills/outbound/adapters/skill.registry';
import { SkillRepositoryAdapter } from '@/server/lilka/skills/outbound/adapters/skill.repository.adapter';
import { SkillFileRepositoryAdapter } from '@/server/lilka/skills/outbound/adapters/skill-file.repository.adapter';
import { SkillFilesystemAdapter } from '@/server/lilka/skills/outbound/adapters/skill-filesystem.adapter';
import { installSkillStartupObservability, skillStartupDiagnostics, withSkillStartupPhase } from '@/server/shared/helpers/skill-startup-observability';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

const logger = { info() {}, debug() {}, warn() {}, error() {} } as never;
async function fixture() {
  if (!process.env.LILKA_DATA_DIR) throw Error('PRIVATE_H01_REQUIRED');
  const root = await mkdtemp(path.join(process.env.LILKA_DATA_DIR, 'revision-cache-')),
    projectId = randomUUID();
  const db = new DataSource({
    type: 'sqlite',
    database: path.join(root, 'lilka.sqlite'),
    entities: [MarketplaceInstallationEntity, SkillEntity, SkillFileEntity, SkillGroupEntity],
    synchronize: true,
  });
  installSkillStartupObservability(db);
  await db.initialize();
  const filesystem = new SkillFilesystemAdapter(logger);
  Object.defineProperty(filesystem, 'skillsDir', { value: path.join(root, 'skills') });
  const mutations = new SkillMutationService(db, filesystem),
    repo = new SkillRepositoryAdapter(logger, db.getRepository(SkillEntity), db.getRepository(SkillFileEntity));
  const sync = new SkillFileSyncService(logger, repo, new SkillFileRepositoryAdapter(db.getRepository(SkillFileEntity)), filesystem, db);
  const registry = new SkillsRegistry(logger, {} as never, {} as never, sync, db);
  const create = (name = 'Revision fixture') =>
    mutations.create({ projectId, name, description: 'Owned cache fixture', files: [{ path: 'rules/one.md', content: 'ORIGINAL_π🙂' }] });
  const counters = () => {
    const phases = skillStartupDiagnostics(db).phases;
    return {
      content: phases.reduce((n, p) => n + p.contentSelects, 0),
      reads: phases.reduce((n, p) => n + p.fsContentReads, 0),
      writes: phases.reduce((n, p) => n + p.fsContentWrites, 0),
      skipped: phases.reduce((n, p) => n + p.packagesSkipped, 0),
      rebuilt: phases.reduce((n, p) => n + p.packagesRebuilt, 0),
    };
  };
  const warm = async () => {
    const before = counters();
    await withSkillStartupPhase(db, 'bootstrap-deferred', () => registry.runBootstrap());
    const after = counters();
    expect(after.content - before.content).toBe(0);
    expect(after.reads - before.reads).toBe(0);
    expect(after.writes - before.writes).toBe(0);
    expect(after.skipped).toBeGreaterThan(before.skipped);
  };
  const current = async (id: string) => db.manager.findOneOrFail(SkillEntity, { where: { id }, relations: ['files', 'group'] });
  return {
    root,
    projectId,
    db,
    filesystem,
    mutations,
    sync,
    registry,
    create,
    counters,
    warm,
    current,
    close: async () => {
      await db.destroy();
      await rm(root, { recursive: true, force: true });
    },
  };
}

test('actual mutation create/update/file/rename/clone/reviewed package caches exact revision before FIRST warm bootstrap', async () => {
  const f = await fixture();
  try {
    const created = await f.create();
    await f.warm();
    await f.mutations.changeFile({ fileId: created.files.find((file) => file.path === 'rules/one.md')!.id, content: 'UPDATED' });
    await f.warm();
    const renamed = await f.mutations.update({ id: created.id, name: 'Renamed fixture', description: 'Changed' });
    expect(renamed).not.toBeNull();
    await f.warm();
    const clone = await f.mutations.cloneToProject({ sourceSkillId: created.id, targetProjectId: randomUUID() });
    expect(clone.id).not.toBe(created.id);
    await f.warm();
    const previous = await f.current(created.id);
    await f.mutations.applyReviewedPackage({
      skillId: created.id,
      projectId: f.projectId,
      expectedVersion: skillPackageVersion(previous, previous.files ?? []),
      files: [
        { path: 'SKILL.md', content: '# Reviewed' },
        { path: 'manifest.json', content: '{}' },
      ],
    });
    await f.warm();
    // A real file-SQLite handle reopen must preserve the cache, without a priming bootstrap.
    await f.db.destroy();
    await f.db.initialize();
    await f.warm();
  } finally {
    await f.close();
  }
});

test('script synchronization keeps revision, while arbitrary stale snapshots cannot bless a newer DB token', async () => {
  const f = await fixture();
  try {
    const created = await f.create();
    await f.sync.syncToFilesystem(created.id);
    await f.warm();
    const stale = await f.current(created.id),
      file = stale.files!.find((file) => file.path === 'rules/one.md')!;
    await f.mutations.changeFile({ fileId: file.id, content: 'AUTHORITATIVE_NEW' });
    await f.sync.syncSnapshotToFilesystem({ ...stale, files: stale.files! });
    expect(await f.filesystem.hasCurrentRevision(skillStorageKey(stale), (await skillPackageRevision(f.db, created.id))!)).toBe(false);
    await f.registry.runBootstrap();
    expect(await readFile(path.join(f.root, 'skills', skillStorageKey(stale), 'rules/one.md'), 'utf8')).toBe('AUTHORITATIVE_NEW');
    await f.warm();
  } finally {
    await f.close();
  }
});

test('external file corruption and raw SQL file mutation invalidate cache; source revocation still denies warm reuse', async () => {
  const f = await fixture();
  try {
    const created = await f.create(),
      key = skillStorageKey(created);
    await f.warm();
    await writeFile(path.join(f.root, 'skills', key, 'rules/one.md'), 'CORRUPTED_LONGER');
    let before = f.counters();
    await withSkillStartupPhase(f.db, 'bootstrap-deferred', () => f.registry.runBootstrap());
    expect(f.counters().rebuilt).toBeGreaterThan(before.rebuilt);
    expect(await readFile(path.join(f.root, 'skills', key, 'rules/one.md'), 'utf8')).toBe('ORIGINAL_π🙂');
    await f.db.query('UPDATE skill_file_entity SET content=? WHERE skillId=? AND path=?', ['RAW_SQL_NEW', created.id, 'rules/one.md']);
    before = f.counters();
    await withSkillStartupPhase(f.db, 'bootstrap-deferred', () => f.registry.runBootstrap());
    expect(f.counters().rebuilt).toBeGreaterThan(before.rebuilt);
    expect(await readFile(path.join(f.root, 'skills', key, 'rules/one.md'), 'utf8')).toBe('RAW_SQL_NEW');
    await f.warm();
    await f.db.query('CREATE TABLE memory_skill_source_review(skill_id TEXT PRIMARY KEY)');
    await f.db.query('INSERT INTO memory_skill_source_review VALUES(?)', [created.id]);
    await expect(f.sync.syncToFilesystem(created.id)).rejects.toThrow('requires review');
    await expect(f.sync.syncIncrementalToFilesystem({ ...created, revision: (await skillPackageRevision(f.db, created.id))! })).rejects.toThrow(
      'requires review',
    );
  } finally {
    await f.close();
  }
});

test('snapshot commit resolves explicit package revision and concurrent normal mutation shares DB-before-FS lock order', async () => {
  const f = await fixture();
  try {
    const name = 'Imported fixture',
      files = [
        { path: 'SKILL.md', content: '# Snapshot' },
        { path: 'manifest.json', content: '{}' },
      ];
    const imported = await f.mutations.withSnapshotFilesystem(
      [{ projectId: f.projectId, name, nextName: skillStorageKey({ name, originProjectId: f.projectId }), files }],
      () =>
        runSerializedTransaction(f.db, (manager) =>
          f.mutations.applySnapshotRecord({
            skillRepository: manager.getRepository(SkillEntity),
            fileRepository: manager.getRepository(SkillFileEntity),
            existing: null,
            projectId: f.projectId,
            name,
            description: 'Snapshot',
            files,
          }),
        ),
    );
    await f.warm();
    await Promise.all([
      f.mutations.withSnapshotFilesystem(
        [{ projectId: f.projectId, name, skillId: imported.id, previousName: skillStorageKey(imported), nextName: skillStorageKey(imported), files }],
        () => runSerializedTransaction(f.db, async () => undefined),
      ),
      f.create('Concurrent fixture'),
    ]);
    await f.warm();
    // A post-commit mismatch suppresses cache trust, not an already committed publication.
    const mismatched = [
      { path: 'SKILL.md', content: '# Unbound bytes' },
      { path: 'manifest.json', content: '{}' },
    ];
    await f.mutations.withSnapshotFilesystem(
      [{ projectId: f.projectId, name, skillId: imported.id, previousName: skillStorageKey(imported), nextName: skillStorageKey(imported), files: mismatched }],
      async () => undefined,
    );
    expect(await readFile(path.join(f.root, 'skills', skillStorageKey(imported), 'SKILL.md'), 'utf8')).toBe('# Unbound bytes');
    expect(await f.filesystem.hasCurrentRevision(skillStorageKey(imported), (await skillPackageRevision(f.db, imported.id))!)).toBe(false);
    await f.registry.runBootstrap();
    await f.warm();
  } finally {
    await f.close();
  }
}, 15000);

test('post-commit cache resolver failure never rolls back committed DB or published files', async () => {
  const f = await fixture();
  try {
    let committed = false;
    const files = [{ path: 'SKILL.md', content: '# COMMITTED' }];
    await f.filesystem.changeSkillDirectory(
      {
        nextName: 'Postcommit fixture',
        files,
        sourceRevision: async () => {
          expect(committed).toBe(true);
          throw Error('CACHE_LOOKUP_FAILED');
        },
      },
      async () => {
        await f.db.query('CREATE TABLE committed_proof(value TEXT)');
        await f.db.query('INSERT INTO committed_proof VALUES(?)', ['COMMITTED']);
        committed = true;
      },
    );
    expect(await f.db.query('SELECT value FROM committed_proof')).toEqual([{ value: 'COMMITTED' }]);
    expect(await readFile(path.join(f.root, 'skills', 'Postcommit fixture', 'SKILL.md'), 'utf8')).toBe('# COMMITTED');
  } finally {
    await f.close();
  }
});

test('failed mutation restores previous DB revision, files and cache without a warm content reload', async () => {
  const f = await fixture();
  try {
    const created = await f.create(),
      oldRevision = await skillPackageRevision(f.db, created.id),
      key = skillStorageKey(created);
    const change = f.filesystem.changeSkillDirectory.bind(f.filesystem);
    f.filesystem.changeSkillDirectory = (input, commit) =>
      change(input, async () => {
        throw Error('COMMIT_FAILURE_BEFORE_DB_COMMIT');
      });
    await expect(f.mutations.changeFile({ fileId: created.files.find((file) => file.path === 'rules/one.md')!.id, content: 'MUST_ROLL_BACK' })).rejects.toThrow(
      'COMMIT_FAILURE_BEFORE_DB_COMMIT',
    );
    f.filesystem.changeSkillDirectory = change;
    expect(await skillPackageRevision(f.db, created.id)).toBe(oldRevision);
    expect((await f.current(created.id)).files!.find((file) => file.path === 'rules/one.md')!.content).toBe('ORIGINAL_π🙂');
    expect(await readFile(path.join(f.root, 'skills', key, 'rules/one.md'), 'utf8')).toBe('ORIGINAL_π🙂');
    await f.warm();
  } finally {
    await f.close();
  }
});
