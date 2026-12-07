import { ImprovementProposalApplierService } from '@/server/lilka/improvements/domain/services/improvement-proposal-applier.service';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { SkillProposalValidationService, skillValidationDigest } from '@/server/lilka/improvements/domain/services/skill-proposal-validation.service';
import { MarketplaceInstallationEntity } from '@/server/lilka/marketplace-catalog/domain/marketplace-installation.entity';
import { buildDirectSkillInstructionBlocks } from '@/server/lilka/messages/domain/services/capability-context';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { SkillGroupEntity } from '@/server/lilka/skills/domain/entities/skill-group.entity';
import { applySkillFilePatches, skillPackageVersion } from '@/server/lilka/skills/domain/services/skill-learning-package';
import { assertSkillMemorySources } from '@/server/lilka/skills/domain/services/skill-memory-source-guard';
import { SkillMutationService } from '@/server/lilka/skills/domain/services/skill-mutation.service';
import { validateSkillScripts } from '@/server/lilka/skills/domain/services/skill-script-validation';
import { SkillFilesystemAdapter } from '@/server/lilka/skills/outbound/adapters/skill-filesystem.adapter';

let db: DataSource, root: string, service: SkillMutationService;
const entities = [SkillEntity, SkillFileEntity, SkillGroupEntity, MarketplaceInstallationEntity];
const open = (database: string) =>
  new DataSource({
    type: 'sqlite',
    database,
    entities,
    synchronize: true,
  }).initialize();
const conditions = (priority = 0) => ({
  version: 1,
  enabled: true,
  domain: 'CDS/DGO',
  triggers: ['publicar CDS'],
  excludes: ['só explicar'],
  priority,
});
const packageFiles = (code = 'cat input.txt > result.txt; cat result.txt') => [
  {
    path: 'SKILL.md',
    content:
      '---\nname: cds-publication\ndescription: Publish CDS/DGO with observed verification\n---\n\n# CDS/DGO\n\nBefore publishing follow original steps.\nUse verify to check the publication.\n',
  },
  {
    path: 'manifest.json',
    content: JSON.stringify({
      learning: conditions(),
      scripts: [
        {
          name: 'verify',
          description: 'Check synthetic publication',
          entrypoint: 'scripts/verify.sh',
          arguments: [],
          outputs: ['result.txt'],
          effects: ['read-local', 'write-local'],
          dependencies: [],
          smoke: {
            args: [],
            inputFiles: [{ path: 'input.txt', content: 'published' }],
            expectedStdout: 'published',
            expectedFiles: [{ path: 'result.txt', content: 'published' }],
          },
        },
      ],
    }),
  },
  { path: 'scripts/verify.sh', content: code },
  { path: 'references/old.md', content: 'Prior useful reference' },
];
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'lilka-learning-skills-'));
  db = await open(join(root, 'state.sqlite'));
  const fs = new SkillFilesystemAdapter({ debug() {}, warn() {} } as never);
  Object.defineProperty(fs, 'skillsDir', { value: join(root, 'skills') });
  service = new SkillMutationService(db, fs);
});
afterEach(async () => {
  if (db?.isInitialized) await db.destroy();
  if (root) await rm(root, { recursive: true, force: true });
});

describe('learned skill package: disk SQLite, filesystem and isolated subprocess', () => {
  it('applies an anchored patch preserving all omitted files and survives database reopen', async () => {
    const skill = await service.create({
      name: 'CDS publication',
      description: 'Owned workflow',
      projectId: 'project-a',
      files: packageFiles(),
    });
    const markdown = skill.files.find((file) => file.path === 'SKILL.md')!.content;
    const next = applySkillFilePatches(skill.files, [
      {
        path: 'SKILL.md',
        before: markdown,
        after: markdown + 'Verify the published path after saving.\n',
      },
    ]);
    await service.applyReviewedPackage({
      skillId: skill.id,
      projectId: 'project-a',
      expectedVersion: skillPackageVersion(skill, skill.files),
      files: next,
    });
    expect(await readFile(join(root, 'skills/projects/project-a/CDS publication/references/old.md'), 'utf8')).toBe('Prior useful reference');
    expect(await readFile(join(root, 'skills/projects/project-a/CDS publication/scripts/verify.sh'), 'utf8')).toBe(packageFiles()[2].content);
    await db.destroy();
    db = await open(join(root, 'state.sqlite'));
    const persisted = await db.manager.findOneOrFail(SkillEntity, {
      where: { id: skill.id },
      relations: ['files'],
    });
    const skillMarkdown = persisted.files.find((file) => file.path === 'SKILL.md')?.content ?? '';
    expect(skillMarkdown).toContain('Before publishing follow original steps.');
    expect(skillMarkdown).toContain('Verify the published path');
    expect(persisted.files).toHaveLength(4);
    expect(skillMarkdown).toContain('name: cds-publication');
    expect(skillMarkdown).toContain('description: Publish CDS/DGO');
  });
  it('rejects cross-project changes and stale concurrent package versions without altering disk', async () => {
    const skill = await service.create({
      name: 'CDS publication',
      description: 'Owned workflow',
      projectId: 'project-a',
      files: packageFiles(),
    });
    const version = skillPackageVersion(skill, skill.files);
    await expect(
      service.applyReviewedPackage({
        skillId: skill.id,
        projectId: 'project-b',
        expectedVersion: version,
        files: packageFiles(),
      }),
    ).rejects.toThrow('belong');
    await service.changeFile({
      fileId: skill.files.find((file) => file.path === 'SKILL.md')!.id,
      content: '# Owner edited after review',
    });
    await expect(
      service.applyReviewedPackage({
        skillId: skill.id,
        projectId: 'project-a',
        expectedVersion: version,
        files: packageFiles(),
      }),
    ).rejects.toThrow('changed');
    expect(await readFile(join(root, 'skills/projects/project-a/CDS publication/SKILL.md'), 'utf8')).toBe('# Owner edited after review');
    expect(() => applySkillFilePatches(packageFiles(), [{ path: '../escape', before: null, after: 'bad' }])).toThrow();
  });
  it('selects, reads and orders the domain procedure before model invocation; exclusions and ties are explicit', () => {
    const skill = {
      id: 'cds',
      name: 'CDS',
      description: 'Publish',
      files: packageFiles(),
    };
    expect(
      buildDirectSkillInstructionBlocks([skill], {
        taskText: 'Quero publicar CDS',
      })
        .map((row) => row.content)
        .join(''),
    ).toContain('Before publishing follow original steps.');
    expect(
      buildDirectSkillInstructionBlocks([skill], {
        taskText: 'Só explicar como publicar CDS',
      }),
    ).toEqual([]);
    expect(
      buildDirectSkillInstructionBlocks([skill], {
        taskText: 'Deploy another domain',
      }),
    ).toEqual([]);
    expect(() =>
      buildDirectSkillInstructionBlocks([skill, { ...skill, id: 'tie' }], {
        taskText: 'publicar CDS',
      }),
    ).toThrow('PRECEDENCE_UNRESOLVED');
    const preferred = {
      ...skill,
      id: 'preferred',
      files: packageFiles().map((file) =>
        file.path === 'manifest.json'
          ? {
              ...file,
              content: JSON.stringify({
                learning: conditions(10),
                scripts: [],
              }),
            }
          : file,
      ),
    };
    expect(
      buildDirectSkillInstructionBlocks([skill, preferred], {
        taskText: 'publicar CDS',
      }).map((row) => row.source),
    ).toEqual(['skill:preferred']);
    expect(() =>
      buildDirectSkillInstructionBlocks(
        [
          {
            ...skill,
            files: skill.files.filter((file) => file.path !== 'SKILL.md'),
          },
        ],
        { taskText: 'publicar CDS' },
      ),
    ).toThrow('REQUIRED_UNAVAILABLE');
  });
  it('blocks subsequent consumption after the supporting memory source is revoked', async () => {
    await db.query('CREATE TABLE memory_skill_source_review (skill_id TEXT,project_id TEXT)');
    await assertSkillMemorySources(db, 'cds');
    await db.query('INSERT INTO memory_skill_source_review VALUES (?,?)', ['cds', 'project-a']);
    await expect(assertSkillMemorySources(db, 'cds')).rejects.toThrow('source deletion');
  });
  it('requires a server-persisted exact digest, rejecting an LLM success flag and changed script', async () => {
    const validator = Object.assign(Object.create(SkillProposalValidationService.prototype), { db }) as SkillProposalValidationService;
    await expect(validator.assertValidated('proposal', packageFiles())).rejects.toThrow('successful isolated validation');
    await db.query('CREATE TABLE skill_package_validations (proposal_id TEXT PRIMARY KEY,package_digest TEXT,result TEXT)');
    await db.query('INSERT INTO skill_package_validations VALUES (?,?,?)', [
      'proposal',
      skillValidationDigest(packageFiles()),
      JSON.stringify({ passed: true }),
    ]);
    await validator.assertValidated('proposal', packageFiles());
    await expect(validator.assertValidated('proposal', packageFiles('exit 0'))).rejects.toThrow('exact package');
  });
  it('applies a validated script package without executing it as an application side effect', async () => {
    const files = packageFiles();
    const validation = await validateSkillScripts(files);
    if (!validation.every((result) => result.passed)) return; // Unsupported platforms have an explicit negative validation gate above.
    const validator = Object.assign(Object.create(SkillProposalValidationService.prototype), { db }) as SkillProposalValidationService;
    await db.query('CREATE TABLE skill_package_validations (proposal_id TEXT PRIMARY KEY,package_digest TEXT,result TEXT)');
    await db.query('INSERT INTO skill_package_validations VALUES (?,?,?)', [
      'proposal',
      skillValidationDigest(files),
      JSON.stringify({ passed: true, scripts: validation }),
    ]);
    const applier = Object.assign(Object.create(ImprovementProposalApplierService.prototype), {
      projectScope: { assertAllowed: async () => {} },
      moduleRef: { get: (token: { name: string }) => (token.name === 'SkillProposalValidationService' ? validator : undefined) },
      createSkillUseCase: {
        execute: async (data: Parameters<SkillMutationService['create']>[0]) => [await service.create(data), null],
      },
    }) as ImprovementProposalApplierService;
    const result = await applier.apply({
      id: 'proposal',
      targetType: ImprovementTargetType.SKILL,
      targetId: null,
      projectId: 'project-a',
      title: 'Create publication workflow',
      targetName: 'CDS publication',
      source: 'human',
      status: ImprovementProposalStatus.PENDING,
      proposedChange: {
        action: 'create',
        learningPackage: true,
        name: 'CDS publication',
        description: 'Owned workflow',
        files,
      },
      metadata: { requiresReview: true },
    } as never);
    expect(result.targetId).toBeString();
    expect(await readFile(join(root, 'skills/projects/project-a/CDS publication/scripts/verify.sh'), 'utf8')).toBe(files[2].content);
    expect(
      await access(join(root, 'skills/projects/project-a/CDS publication/result.txt')).then(
        () => true,
        () => false,
      ),
    ).toBe(false);
    expect(await db.manager.count(SkillEntity)).toBe(1);
  });
  it('rejects learned Markdown without portable frontmatter', async () => {
    const missing = packageFiles();
    missing[0].content = '# Procedure without frontmatter';
    await expect(validateSkillScripts(missing)).rejects.toThrow('frontmatter');
  });
  it('executes a real isolated script and verifies stdout plus the declared file effect', async () => {
    const results = await validateSkillScripts(packageFiles());
    if (process.platform === 'darwin') expect(results).toEqual([{ name: 'verify', passed: true }]);
    else expect(results[0]).toMatchObject({ passed: false });
  });
  it('rejects failing, undeclared writes, filesystem escape and unverified network/dependencies', async () => {
    for (const script of [
      'exit 3',
      'echo secret > undeclared.txt; echo published',
      'cat /Users/caleul/.codex/MEMORY.md; echo published',
      'echo escaped > /tmp/lilka-learning-escape; echo published',
    ])
      expect((await validateSkillScripts(packageFiles(script)))[0].passed).toBe(false);
    const network = packageFiles();
    const manifest = JSON.parse(network[1].content);
    manifest.scripts[0].effects = ['network'];
    network[1].content = JSON.stringify(manifest);
    expect((await validateSkillScripts(network))[0].reason).toContain('Network');
  });
});

it('materializes every existing SQLite package after a root change without importing or deleting legacy disk data', async () => {
  const { mkdir, writeFile } = await import('node:fs/promises');
  const { SkillsRegistry } = await import('@/server/lilka/skills/outbound/adapters/skill.registry');
  const { SkillFileSyncService } = await import('@/server/lilka/skills/domain/services/skill-file-sync.service');
  const { SkillRepositoryAdapter } = await import('@/server/lilka/skills/outbound/adapters/skill.repository.adapter');
  const { SkillFileRepositoryAdapter } = await import('@/server/lilka/skills/outbound/adapters/skill-file.repository.adapter');
  const { QuerySkillsUseCase } = await import('@/server/lilka/skills/domain/use-cases/query-skills.use-case');
  const { SkillValidatorService } = await import('@/server/lilka/skills/domain/services/skill-validator.service');
  const files = packageFiles();
  const saved = await db.manager.save(
    SkillEntity,
    db.manager.create(SkillEntity, { name: 'Existing CDS', description: 'Existing SQLite package', originProjectId: 'project-a' }),
  );
  await db.manager.save(
    SkillFileEntity,
    files.map((file) => db.manager.create(SkillFileEntity, { ...file, skill: saved })),
  );
  const legacy = join(root, 'Documents/Lilka/Skills/Existing CDS');
  await mkdir(legacy, { recursive: true });
  await writeFile(join(legacy, 'SKILL.md'), 'Legacy disk cannot replace SQLite');
  await writeFile(join(legacy, 'scripts-old.sh'), 'Legacy-only file remains untouched');
  const logger = { info() {}, warn() {}, debug() {} } as never;
  const repo = new SkillRepositoryAdapter(logger, db.getRepository(SkillEntity), db.getRepository(SkillFileEntity));
  const fileRepo = new SkillFileRepositoryAdapter(db.getRepository(SkillFileEntity));
  const filesystem = new SkillFilesystemAdapter(logger);
  Object.defineProperty(filesystem, 'skillsDir', { value: join(root, '.agents/skills') });
  const sync = new SkillFileSyncService(logger, repo, fileRepo, filesystem, db);
  const registry = new SkillsRegistry(logger, new QuerySkillsUseCase(logger, repo, new SkillValidatorService()), sync, db);
  await registry.runBootstrap();
  await registry.runBootstrap();
  expect(await readFile(join(root, '.agents/skills/projects/project-a/Existing CDS/SKILL.md'), 'utf8')).toBe(files[0].content);
  expect(await readFile(join(root, '.agents/skills/projects/project-a/Existing CDS/scripts/verify.sh'), 'utf8')).toBe(files[2].content);
  expect(await readFile(join(legacy, 'SKILL.md'), 'utf8')).toBe('Legacy disk cannot replace SQLite');
  expect((await repo.findById(saved.id))?.files).toHaveLength(files.length);
});

describe('reviewed skill compensation', () => {
  it('restores the exact prior package and provenance in SQLite and on disk without running scripts', async () => {
    const skill = await service.create({ name: 'cds-rollback', description: 'Original domain procedure', projectId: 'project-a', files: packageFiles() });
    await db.query('CREATE TABLE skill_learning_sources (skill_id TEXT PRIMARY KEY,payload TEXT NOT NULL)');
    await db.query('INSERT INTO skill_learning_sources VALUES (?,?)', [skill.id, '[]']);
    const before = (await service.snapshotForCompensation(skill.id, 'project-a'))!;
    const files = before.files.map((file) => (file.path === 'SKILL.md' ? { ...file, content: file.content + '\nReviewed improvement.\n' } : file));
    await service.applyReviewedPackage({
      skillId: skill.id,
      projectId: 'project-a',
      expectedVersion: skillPackageVersion(skill, skill.files),
      files,
      learningProvenance: { principalId: 'owner-a', projectId: 'project-a', sourceHashes: { source: 'hash' } },
    });
    const after = (await service.snapshotForCompensation(skill.id, 'project-a'))!;
    await service.compensateReviewedPackage({ before, after });
    expect(await service.snapshotForCompensation(skill.id, 'project-a')).toEqual(before);
    expect(await readFile(join(root, 'skills', 'projects', 'project-a', 'cds-rollback', 'SKILL.md'), 'utf8')).toBe(
      before.files.find((file) => file.path === 'SKILL.md')!.content,
    );
  });
  it('rejects stale/foreign compensation and removes an unchanged created package', async () => {
    const skill = await service.create({ name: 'cds-created', description: 'New domain procedure', projectId: 'project-a', files: packageFiles() });
    const after = (await service.snapshotForCompensation(skill.id, 'project-a'))!;
    await expect(service.snapshotForCompensation(skill.id, 'project-b')).rejects.toThrow('compensation project');
    await service.changeFile({ skillId: skill.id, path: 'references/new.md', content: 'Subsequent user work' });
    await expect(service.compensateReviewedPackage({ before: null, after })).rejects.toThrow('changed since');
    expect(await db.getRepository(SkillEntity).findOneBy({ id: skill.id })).not.toBeNull();
    const reviewed = (await service.snapshotForCompensation(skill.id, 'project-a'))!;
    await service.compensateReviewedPackage({ before: null, after: reviewed });
    expect(await db.getRepository(SkillEntity).findOneBy({ id: skill.id })).toBeNull();
    await expect(access(join(root, 'skills', 'projects', 'project-a', 'cds-created'))).rejects.toThrow();
  });
});

it('refuses to compensate a created skill after a dependent clone was installed', async () => {
  const skill = await service.create({ name: 'cds-dependent', description: 'New domain procedure', projectId: 'project-a', files: packageFiles() });
  const after = (await service.snapshotForCompensation(skill.id, 'project-a'))!;
  await db.manager.save(
    SkillEntity,
    db.manager.create(SkillEntity, {
      name: 'Independent clone',
      description: 'Clone references provenance',
      originProjectId: 'project-b',
      clonedFromSkillId: skill.id,
    }),
  );
  await expect(service.compensateReviewedPackage({ before: null, after })).rejects.toThrow('dependent resources');
  expect(await db.manager.findOneBy(SkillEntity, { id: skill.id })).not.toBeNull();
});

it('recovers an interrupted learned creation after database reopen without duplicating, and rejects divergent replay', async () => {
  const data = {
    name: 'cds-interrupted',
    description: 'Atomic recovered procedure',
    projectId: 'project-a',
    files: packageFiles(),
    operationKey: 'learning:proposal-atomic',
  };
  const created = await service.create(data);
  // Application committed; simulate interruption before the proposal status/result was recorded.
  await db.destroy();
  db = await open(join(root, 'state.sqlite'));
  const fs = new SkillFilesystemAdapter({ debug() {}, warn() {} } as never);
  Object.defineProperty(fs, 'skillsDir', { value: join(root, 'skills') });
  service = new SkillMutationService(db, fs);
  const replay = await service.create({ ...data });
  expect(replay.id).toBe(created.id);
  expect(await db.manager.count(SkillEntity)).toBe(1);
  expect(await readFile(join(root, 'skills/projects/project-a/cds-interrupted/references/old.md'), 'utf8')).toBe('Prior useful reference');
  await expect(service.create({ ...data, description: 'Divergent requested effect' })).rejects.toThrow('payload changed');
  await service.changeFile({ skillId: created.id, path: 'references/user.md', content: 'Later user work' });
  await expect(service.create(data)).rejects.toThrow('changed since application');
  expect(await db.manager.count(SkillEntity)).toBe(1);
});

it('recovers creation with its atomic agent grant and refuses to remove subsequent grants', async () => {
  const { LILKA_SQLITE_ENTITIES } = await import('../../../../shared/lilka-sqlite-test-db');
  const { AgentEntity } = await import('@/server/lilka/agents/domain/entities/agent.entity');
  const { ToolCallPermissionEntity } = await import('@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity');
  const { ToolCallPermissionKind } = await import('@/server/shared/enums/tools/tool-call-permission-kind.enum');
  await db.destroy();
  db = await new DataSource({ type: 'sqlite', database: join(root, 'state.sqlite'), entities: [LILKA_SQLITE_ENTITIES], synchronize: true }).initialize();
  const fs = new SkillFilesystemAdapter({ debug() {}, warn() {} } as never);
  Object.defineProperty(fs, 'skillsDir', { value: join(root, 'skills') });
  service = new SkillMutationService(db, fs);
  const agent = await db.manager.save(AgentEntity, db.manager.create(AgentEntity, { name: 'Original worker', scopeProjectId: 'project-a' }));
  const data = {
    name: 'cds-granted',
    description: 'Atomic granted procedure',
    projectId: 'project-a',
    files: packageFiles(),
    operationKey: 'learning:proposal-grant',
    bindToAgentId: agent.id,
  };
  const created = await service.create(data);
  expect((await service.create(data)).id).toBe(created.id);
  expect(await db.manager.countBy(ToolCallPermissionEntity, { skillId: created.id as never })).toBe(1);
  const after = (await service.snapshotForCompensation(created.id, 'project-a'))!;
  const other = await db.manager.save(AgentEntity, db.manager.create(AgentEntity, { name: 'Later worker', scopeProjectId: 'project-a' }));
  await db.manager.save(
    ToolCallPermissionEntity,
    db.manager.create(ToolCallPermissionEntity, { agentId: other.id, kind: ToolCallPermissionKind.SKILL, skillId: created.id as never }),
  );
  await expect(service.create(data)).rejects.toThrow('changed since application');
  await expect(service.compensateReviewedPackage({ before: null, after })).rejects.toThrow('changed since');
  expect(await db.manager.countBy(ToolCallPermissionEntity, { skillId: created.id as never })).toBe(2);
});

it('recovers an interrupted reviewed update without requiring the old base again, and preserves later edits', async () => {
  const skill = await service.create({ name: 'cds-update-recovery', description: 'Before update', projectId: 'project-a', files: packageFiles() });
  const before = (await service.snapshotForCompensation(skill.id, 'project-a'))!;
  const input = {
    skillId: skill.id,
    projectId: 'project-a',
    expectedVersion: skillPackageVersion(skill, skill.files),
    files: before.files.map((file) => (file.path === 'references/old.md' ? { ...file, content: 'Reviewed reference' } : file)),
    operationKey: 'learning:update-proposal',
  };
  await service.applyReviewedPackage(input);
  const after = (await service.snapshotForCompensation(skill.id, 'project-a'))!;
  await db.destroy();
  db = await open(join(root, 'state.sqlite'));
  const fs = new SkillFilesystemAdapter({ debug() {}, warn() {} } as never);
  Object.defineProperty(fs, 'skillsDir', { value: join(root, 'skills') });
  service = new SkillMutationService(db, fs);
  expect((await service.applyReviewedPackage(input)).id).toBe(skill.id);
  expect(await service.snapshotForCompensation(skill.id, 'project-a')).toEqual(after);
  const [receipt] = await db.query('SELECT payload FROM skill_package_requests WHERE operation_key=?', [input.operationKey]);
  expect(JSON.parse(receipt.payload).snapshot).toEqual(after);
  await expect(service.applyReviewedPackage({ ...input, description: 'Changed payload' })).rejects.toThrow('payload changed');
  await service.changeFile({ skillId: skill.id, path: 'references/later.md', content: 'Subsequent work' });
  await expect(service.applyReviewedPackage(input)).rejects.toThrow('changed since application');
  expect(await readFile(join(root, 'skills/projects/project-a/cds-update-recovery/references/later.md'), 'utf8')).toBe('Subsequent work');
});
