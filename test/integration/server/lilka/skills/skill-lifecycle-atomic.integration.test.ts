import { buildScriptSkillFiles } from '@/client/lilka/features/console/views/SkillsView/script-skill-draft';
import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { access, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { MarketplaceInstallationEntity } from '@/server/lilka/marketplace-catalog/domain/marketplace-installation.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { SkillGroupEntity } from '@/server/lilka/skills/domain/entities/skill-group.entity';
import { SkillMutationService } from '@/server/lilka/skills/domain/services/skill-mutation.service';
import { SkillValidatorService } from '@/server/lilka/skills/domain/services/skill-validator.service';
import { QuerySkillsUseCase } from '@/server/lilka/skills/domain/use-cases/query-skills.use-case';
import { SkillRouter } from '@/server/lilka/skills/inbound/routers/skill.router';
import { SkillRepositoryAdapter } from '@/server/lilka/skills/outbound/adapters/skill.repository.adapter';
import { SkillFilesystemAdapter } from '@/server/lilka/skills/outbound/adapters/skill-filesystem.adapter';
import { SkillScopeUniquenessMigration } from '@/server/lilka/skills/outbound/seed/skill-scope-uniqueness.migration';

let db: DataSource, root: string, service: SkillMutationService, filesystem: SkillFilesystemAdapter;
const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'lilka-skill-lifecycle-'));
  db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [MarketplaceInstallationEntity, SkillEntity, SkillFileEntity, SkillGroupEntity],
    synchronize: true,
  }).initialize();
  filesystem = new SkillFilesystemAdapter({ debug() {}, warn() {} } as never);
  Object.defineProperty(filesystem, 'skillsDir', { value: root });
  service = new SkillMutationService(db, filesystem);
});
afterEach(async () => {
  if (db?.isInitialized) await db.destroy();
  if (root) await rm(root, { recursive: true, force: true });
});
const create = (name = 'Original') =>
  service.create({ name, description: 'Original description', content: '# Original prompt', files: [{ path: 'rules/rule.md', content: 'Rule' }] });
describe('skills database and filesystem lifecycle', () => {
  it('creates a structured script draft atomically with a matching executable manifest', async () => {
    const files = buildScriptSkillFiles(
      { enabled: true, name: 'marker', runtime: 'sh', arguments: '', effects: 'Print only', content: 'printf QA_MARKER' },
      'Script fixture',
      'Inert script fixture',
    );
    const created = await service.create({ name: 'Script fixture', description: 'Inert script fixture', files });
    const stored = await db.getRepository(SkillFileEntity).find({ where: { skill: { id: created.id } } });
    expect(stored.map((file) => file.path).sort()).toEqual(['SKILL.md', 'manifest.json', 'scripts/marker.sh']);
    expect(JSON.parse(stored.find((file) => file.path === 'manifest.json')!.content).scripts[0].entrypoint).toBe('scripts/marker.sh');
    const before = await db.getRepository(SkillEntity).count();
    await expect(
      service.create({
        name: 'Invalid script fixture',
        description: 'Inert invalid fixture',
        files: [{ path: 'manifest.json', content: JSON.stringify({ scripts: [{ entrypoint: '../escape.sh' }] }) }],
      }),
    ).rejects.toThrow();
    expect(await db.getRepository(SkillEntity).count()).toBe(before);
  });
  it('keeps project and read-only filters through the router into database reads', async () => {
    const own = await service.create({ name: 'Selected project', description: 'Selected project skill', projectId: 'project-a' });
    await service.create({ name: 'Another project', description: 'Unrelated project skill', projectId: 'project-b' });
    const global = await service.create({ name: 'Global read only', description: 'Personal global skill' });
    const logger = { debug() {}, info() {}, warn() {} } as never;
    const querySkillsUseCase = new QuerySkillsUseCase(
      logger,
      new SkillRepositoryAdapter(logger, db.getRepository(SkillEntity), db.getRepository(SkillFileEntity)),
      new SkillValidatorService(),
    );
    const router = Object.assign(Object.create(SkillRouter.prototype), { logger, querySkillsUseCase }) as SkillRouter;
    expect((await router.querySkills({ projectId: 'project-a', includeGlobal: false }))?.map((skill) => skill.id)).toEqual([own.id]);
    expect((await router.querySkills({ projectId: 'project-a', includeGlobal: true }))?.map((skill) => skill.id).sort()).toEqual([own.id, global.id].sort());
    expect((await router.querySkills({ projectId: 'project-a', includeReadOnly: false }))?.map((skill) => skill.id)).toEqual([own.id]);
  });

  it('keeps case-insensitive names unique per project while allowing the same name in another project', async () => {
    await service.create({ name: 'Deploy', description: 'Project deployment', projectId: 'project-a' });
    await expect(service.create({ name: ' deploy ', description: 'Duplicate deployment', projectId: 'project-a' })).rejects.toThrow('neste projeto');
    const other = await service.create({ name: 'DEPLOY', description: 'Other project deployment', projectId: 'project-b' });
    expect(other.originProjectId).toBe('project-b');
    expect(await exists(join(root, 'projects', 'project-a', 'Deploy', 'SKILL.md'))).toBe(true);
    expect(await exists(join(root, 'projects', 'project-b', 'DEPLOY', 'SKILL.md'))).toBe(true);
  });

  it('migrates historical case-insensitive collisions and enforces the scoped unique index', async () => {
    const first = await service.create({ name: 'Deploy', description: 'First', projectId: 'project-a' });
    const duplicate = await db.manager.save(
      SkillEntity,
      db.manager.create(SkillEntity, {
        id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
        name: ' deploy ',
        description: 'Second',
        originProjectId: 'project-a',
        installationOrigin: 'local',
      }),
    );
    await db.manager.save([
      db.manager.create(SkillFileEntity, { skill: duplicate, path: 'SKILL.md', content: '# Second' }),
      db.manager.create(SkillFileEntity, { skill: duplicate, path: 'manifest.json', content: JSON.stringify({ name: ' deploy ', custom: true }) }),
    ]);

    await new SkillScopeUniquenessMigration(db, service).onModuleInit();

    const migrated = await db.manager.findOneOrFail(SkillEntity, { where: { id: duplicate.id }, relations: ['files'] });
    expect(migrated.name).toBe('deploy (2)');
    expect(JSON.parse(migrated.files?.find((file) => file.path === 'manifest.json')?.content ?? '{}')).toEqual({ name: 'deploy (2)', custom: true });
    expect(await readFile(join(root, 'projects', 'project-a', 'Deploy', 'SKILL.md'), 'utf8')).toBe('# Deploy\n\nFirst\n');
    expect(await readFile(join(root, 'projects', 'project-a', 'deploy (2)', 'SKILL.md'), 'utf8')).toBe('# Second');
    await expect(
      db.manager.save(
        SkillEntity,
        db.manager.create(SkillEntity, { name: 'DEPLOY', description: 'Third', originProjectId: 'project-a', installationOrigin: 'local' }),
      ),
    ).rejects.toThrow();
    expect(first.id).not.toBe(duplicate.id);
  });

  it('clones a complete package independently and reuses concurrent lineage in the destination project', async () => {
    const source = await create('Reusable');
    const [first, second] = await Promise.all([
      service.cloneToProject({ sourceSkillId: source.id, targetProjectId: 'project-a' }),
      service.cloneToProject({ sourceSkillId: source.id, targetProjectId: 'project-a' }),
    ]);
    expect(second.id).toBe(first.id);
    expect(first.id).not.toBe(source.id);
    expect(first.originProjectId).toBe('project-a');
    expect(first.clonedFromSkillId).toBe(source.id);
    expect(first.files.map((file) => file.path).sort()).toEqual(source.files.map((file) => file.path).sort());
    await service.changeFile({ fileId: first.files.find((file) => file.path === 'SKILL.md')!.id, content: '# Project copy' });
    expect(await readFile(join(root, 'Reusable', 'SKILL.md'), 'utf8')).toBe('# Original prompt');
    expect(await readFile(join(root, 'projects', 'project-a', 'Reusable', 'SKILL.md'), 'utf8')).toBe('# Project copy');
  });

  it('rolls back snapshot database and staged filesystem changes together', async () => {
    const files = [
      { path: 'SKILL.md', content: '# Imported' },
      { path: 'manifest.json', content: JSON.stringify({ name: 'Imported' }) },
    ];
    await expect(
      service.withSnapshotFilesystem([{ projectId: 'project-a', name: 'Imported', nextName: 'projects/project-a/Imported', files }], () =>
        db.transaction(async (manager) => {
          await service.applySnapshotRecord({
            skillRepository: manager.getRepository(SkillEntity),
            fileRepository: manager.getRepository(SkillFileEntity),
            existing: null,
            projectId: 'project-a',
            name: 'Imported',
            description: 'Imported snapshot skill',
            files,
          });
          throw new Error('later snapshot failure');
        }),
      ),
    ).rejects.toThrow('later snapshot failure');
    expect(await db.manager.count(SkillEntity)).toBe(0);
    expect(await exists(join(root, 'projects', 'project-a', 'Imported'))).toBe(false);
  });

  it('imports two snapshot skill packages in one transaction and restores both if the commit fails', async () => {
    const snapshot = (suffix: string) =>
      ['First', 'Second'].map((name) => ({
        projectId: 'project-a',
        name,
        previousName: `projects/project-a/${name}`,
        nextName: `projects/project-a/${name}`,
        files: [{ path: 'SKILL.md', content: `# ${name} ${suffix}` }],
      }));
    const apply = (suffix: string, fail = false) =>
      service.withSnapshotFilesystem(snapshot(suffix), () =>
        db.transaction(async (manager) => {
          for (const change of snapshot(suffix)) {
            const name = change.nextName.slice('projects/project-a/'.length);
            await service.applySnapshotRecord({
              skillRepository: manager.getRepository(SkillEntity),
              fileRepository: manager.getRepository(SkillFileEntity),
              existing: await manager.findOne(SkillEntity, { where: { name }, relations: ['files'] }),
              projectId: 'project-a',
              name,
              description: 'Shared snapshot package',
              files: change.files,
            });
          }
          if (fail) throw new Error('later snapshot failure');
        }),
      );
    await apply('original');
    expect(await db.manager.count(SkillEntity)).toBe(2);
    await expect(apply('replacement', true)).rejects.toThrow('later snapshot failure');
    for (const name of ['First', 'Second']) {
      expect(await readFile(join(root, 'projects', 'project-a', name, 'SKILL.md'), 'utf8')).toBe(`# ${name} original`);
      const stored = await db.manager.findOneOrFail(SkillEntity, { where: { name }, relations: ['files'] });
      expect(stored.files?.[0].content).toBe(`# ${name} original`);
    }
    expect((await readdir(root)).some((name) => name.startsWith('.lilka-skill-'))).toBe(false);
  });

  it('queues a detached callback after its owner ends instead of bypassing another active change', async () => {
    const requestChild = Promise.withResolvers<void>();
    const childRequested = Promise.withResolvers<void>();
    const competitorEntered = Promise.withResolvers<void>();
    const releaseCompetitor = Promise.withResolvers<void>();
    const order: string[] = [];
    let child: Promise<void> = Promise.resolve();
    const change = (name: string) => ({ nextName: name, files: [{ path: 'SKILL.md', content: `# ${name}` }] });
    await filesystem.changeSkillDirectory(change('Owner'), async () => {
      child = (async () => {
        await requestChild.promise;
        childRequested.resolve();
        await filesystem.changeSkillDirectory(change('Detached'), async () => {
          order.push('detached');
        });
      })();
    });
    const competitor = filesystem.changeSkillDirectory(change('Concurrent'), async () => {
      order.push('concurrent-start');
      competitorEntered.resolve();
      await releaseCompetitor.promise;
      order.push('concurrent-end');
    });
    await competitorEntered.promise;
    requestChild.resolve();
    await childRequested.promise;
    // A short bounded wait proves it remains queued while the competitor owns the root.
    const settled = await Promise.race([child.then(() => true), Bun.sleep(30).then(() => false)]);
    releaseCompetitor.resolve();
    await Promise.all([child, competitor]);
    expect(settled).toBe(false);
    expect(order).toEqual(['concurrent-start', 'concurrent-end', 'detached']);
  });

  it('renames without changing IDs or authored instructions and removes the old directory', async () => {
    const before = await create();
    const renamed = await service.update({ id: before.id, name: 'Renamed', description: 'New description' });
    expect(renamed?.id).toBe(before.id);
    expect(renamed?.files.map((file) => file.id).sort()).toEqual(before.files.map((file) => file.id).sort());
    expect(await exists(join(root, 'Original'))).toBe(false);
    expect(await readFile(join(root, 'Renamed', 'SKILL.md'), 'utf8')).toBe('# Original prompt');
    expect(JSON.parse(await readFile(join(root, 'Renamed', 'manifest.json'), 'utf8'))).toMatchObject({ name: 'Renamed', description: 'New description' });
    expect(await readFile(join(root, 'Renamed', 'rules/rule.md'), 'utf8')).toBe('Rule');
  });
  it('rejects create or rename collisions without changing either resource', async () => {
    const first = await create();
    await create('Other');
    await expect(create()).rejects.toThrow('Já existe');
    await expect(service.update({ id: first.id, name: 'Other' })).rejects.toThrow('Já existe');
    expect(await db.manager.count(SkillEntity)).toBe(2);
    expect((await readdir(root)).sort()).toEqual(['Original', 'Other']);
  });
  it('reuses identical files from another database without overwriting changed content', async () => {
    const first = await create();
    await db.manager.delete(SkillEntity, first.id);
    const restored = await create();
    expect(restored.id).not.toBe(first.id);
    expect(await readFile(join(root, 'Original', 'SKILL.md'), 'utf8')).toBe('# Original prompt');
    await db.manager.delete(SkillEntity, restored.id);
    await expect(service.create({ name: 'Original', description: 'Different description', content: 'Different prompt' })).rejects.toThrow('destino');
    expect(await db.manager.count(SkillEntity)).toBe(0);
    expect(await readFile(join(root, 'Original', 'SKILL.md'), 'utf8')).toBe('# Original prompt');
  });

  it('rejects blank renames and file collisions while preserving the skill', async () => {
    const skill = await create();
    await expect(service.update({ id: skill.id, name: '   ' })).rejects.toThrow();
    const file = skill.files.find((item) => item.path === 'rules/rule.md')!;
    await expect(service.changeFile({ fileId: file.id, path: 'SKILL.md' })).rejects.toThrow('Já existe');
    expect((await db.manager.findOneByOrFail(SkillEntity, { id: skill.id })).name).toBe('Original');
    expect(await readFile(join(root, 'Original', 'SKILL.md'), 'utf8')).toBe('# Original prompt');
  });

  it('preserves plugin-owned skills and files when direct mutations are denied', async () => {
    const skill = await create();
    await db.manager.update(SkillEntity, skill.id, { originCapabilityId: '00000000-0000-4000-8000-000000000001' });
    await expect(service.update({ id: skill.id, name: 'Forbidden' })).rejects.toThrow('read-only');
    await expect(service.remove(skill.id)).rejects.toThrow('read-only');
    await expect(service.changeFile({ fileId: skill.files[0].id, content: 'Forbidden' })).rejects.toThrow('read-only');
    expect(await readFile(join(root, 'Original', 'SKILL.md'), 'utf8')).toBe('# Original prompt');
    expect(await db.manager.count(SkillEntity)).toBe(1);
  });

  it('rolls back database creation when filesystem validation fails', async () => {
    await expect(service.create({ name: '../outside', description: 'Invalid resource' })).rejects.toThrow();
    expect(await db.manager.count(SkillEntity)).toBe(0);
    expect(await db.manager.count(SkillFileEntity)).toBe(0);
    expect(await readdir(root)).toEqual([]);
  });
  it.each(['rename', 'delete', 'file'])('restores database and files if %s commit fails', async (mode) => {
    const skill = await create();
    const runner = db.createQueryRunner();
    const commit = runner.commitTransaction;
    runner.commitTransaction = async () => {
      throw new Error('Injected commit failure');
    };
    try {
      await expect(
        mode === 'rename'
          ? service.update({ id: skill.id, name: 'Renamed' })
          : mode === 'delete'
            ? service.remove(skill.id)
            : service.changeFile({ fileId: skill.files.find((file) => file.path === 'SKILL.md')!.id, content: 'Changed' }),
      ).rejects.toThrow('Injected commit failure');
    } finally {
      runner.commitTransaction = commit;
    }
    expect((await db.manager.findOneByOrFail(SkillEntity, { id: skill.id })).name).toBe('Original');
    expect(await readFile(join(root, 'Original', 'SKILL.md'), 'utf8')).toBe('# Original prompt');
    expect(await readdir(root)).toEqual(['Original']);
  });
  it('renames and deletes files and then deletes the skill without stale files', async () => {
    const skill = await create();
    const rule = skill.files.find((file) => file.path === 'rules/rule.md')!;
    await service.changeFile({ fileId: rule.id, path: 'rules/new.md', content: 'New rule' });
    expect(await exists(join(root, 'Original', 'rules/rule.md'))).toBe(false);
    expect(await readFile(join(root, 'Original', 'rules/new.md'), 'utf8')).toBe('New rule');
    await service.changeFile({ fileId: rule.id, remove: true });
    expect(await exists(join(root, 'Original', 'rules/new.md'))).toBe(false);
    await service.remove(skill.id);
    expect(await db.manager.count(SkillEntity)).toBe(0);
    expect(await db.manager.count(SkillFileEntity)).toBe(0);
    expect(await readdir(root)).toEqual([]);
  });
});

describe('marketplace skill identity and atomic replacement', () => {
  const source = { catalogId: 'publisher/repository/skill/demo', version: '1.0.0', digest: 'a'.repeat(64) };
  const payload = {
    name: 'Original',
    description: 'Catalog description',
    files: [
      { path: 'SKILL.md', content: 'CATALOG' },
      { path: 'references/guide.md', content: 'REFERENCE' },
    ],
    source,
  };
  it('preserves local homonyms, repeats by ID, updates files exactly, and forgets only the removed target', async () => {
    const local = await create();
    const first = await service.importFiles(payload);
    expect(first.skillId).not.toBe(local.id);
    expect(await readFile(join(root, 'Original', 'SKILL.md'), 'utf8')).toBe('# Original prompt');
    expect(await service.importFiles(payload)).toEqual(first);
    expect(await db.manager.count(SkillEntity)).toBe(2);
    await expect(service.importFiles({ ...payload, source: { ...source, digest: 'b'.repeat(64) } })).rejects.toThrow('digest');
    expect(
      await service.importFiles({
        ...payload,
        source: { ...source, version: '1.0.1', digest: 'b'.repeat(64) },
        files: [{ path: 'SKILL.md', content: 'UPDATED' }],
      }),
    ).toEqual(first);
    const installed = await db.manager.findOneByOrFail(SkillEntity, { id: first.skillId });
    expect(await readFile(join(root, installed.name, 'SKILL.md'), 'utf8')).toBe('UPDATED');
    expect(await exists(join(root, installed.name, 'references/guide.md'))).toBe(false);
    await service.remove(first.skillId);
    expect(await db.manager.count(MarketplaceInstallationEntity)).toBe(0);
    expect(await exists(join(root, installed.name))).toBe(false);
    expect(await readFile(join(root, 'Original', 'SKILL.md'), 'utf8')).toBe('# Original prompt');
    expect((await service.importFiles(payload)).skillId).not.toBe(first.skillId);
  });
  it('rolls back imported files, metadata, and ledger together when commit fails', async () => {
    const first = await service.importFiles(payload);
    const runner = db.createQueryRunner();
    const original = runner.commitTransaction;
    runner.commitTransaction = async () => {
      throw new Error('Commit failed');
    };
    try {
      await expect(
        service.importFiles({ ...payload, source: { ...source, version: '2.0.0' }, files: [{ path: 'SKILL.md', content: 'BROKEN' }] }),
      ).rejects.toThrow('Commit failed');
    } finally {
      runner.commitTransaction = original;
    }
    expect(await readFile(join(root, 'Original', 'SKILL.md'), 'utf8')).toBe('CATALOG');
    expect((await db.manager.findOneByOrFail(MarketplaceInstallationEntity, { catalogId: source.catalogId })).version).toBe('1.0.0');
    expect((await db.manager.findOneByOrFail(SkillEntity, { id: first.skillId })).promptTemplate).toBe('CATALOG');
  });
});
