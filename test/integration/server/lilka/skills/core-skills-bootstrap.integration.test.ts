import { readFileSync } from 'node:fs';
import 'reflect-metadata';
import { describe, expect, it } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { MarketplaceInstallationEntity } from '@/server/lilka/marketplace-catalog/domain/marketplace-installation.entity';
import { AssignOrphansToDefaultProjectSeed } from '@/server/lilka/projects/outbound/seed/assign-orphans-to-default-project.seed';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { SkillGroupEntity } from '@/server/lilka/skills/domain/entities/skill-group.entity';
import { SkillMutationService } from '@/server/lilka/skills/domain/services/skill-mutation.service';
import { CloneSkillToProjectUseCase } from '@/server/lilka/skills/domain/use-cases/clone-skill-to-project.use-case';
import { CreateSkillUseCase } from '@/server/lilka/skills/domain/use-cases/create-skill.use-case';
import { CreateSkillFileUseCase } from '@/server/lilka/skills/domain/use-cases/create-skill-file.use-case';
import { QuerySkillByNameUseCase } from '@/server/lilka/skills/domain/use-cases/query-skill-by-name.use-case';
import { UpdateSkillUseCase } from '@/server/lilka/skills/domain/use-cases/update-skill.use-case';
import { UpdateSkillFileUseCase } from '@/server/lilka/skills/domain/use-cases/update-skill-file.use-case';
import { SkillRepositoryAdapter } from '@/server/lilka/skills/outbound/adapters/skill.repository.adapter';
import { SkillFilesystemAdapter } from '@/server/lilka/skills/outbound/adapters/skill-filesystem.adapter';
import { CORE_SKILL_DEFINITIONS, CoreSkillsSeed } from '@/server/lilka/skills/outbound/seed/core-skills.seed';

describe('native core skills bootstrap', () => {
  it('persists and materializes harness guidance, upgrades it and remains idempotent', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-core-skills-'));
    const db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [MarketplaceInstallationEntity, SkillEntity, SkillFileEntity, SkillGroupEntity],
      synchronize: true,
    }).initialize();
    try {
      const logger = { info() {}, debug() {}, warn() {}, error() {} } as never;
      const filesystem = new SkillFilesystemAdapter(logger);
      Object.defineProperty(filesystem, 'skillsDir', { value: root });
      const mutations = new SkillMutationService(db, filesystem);
      await mutations.create({
        name: 'Lilka Harness Engineer',
        description: 'Independent project copy',
        content: '# Custom project procedure',
        projectId: 'shadow-project',
      });
      const query = new QuerySkillByNameUseCase(logger, new SkillRepositoryAdapter(logger, db.getRepository(SkillEntity), db.getRepository(SkillFileEntity)));
      const seed = new CoreSkillsSeed(
        logger,
        new CreateSkillUseCase(logger, mutations),
        new UpdateSkillUseCase(logger, mutations),
        new CreateSkillFileUseCase(mutations),
        new UpdateSkillFileUseCase(mutations),
        query,
      );
      await seed.runBootstrap();
      const skill = await query.execute('Lilka Harness Engineer', null);
      expect(skill?.installationOrigin).toBe('system');
      expect(skill?.originProjectId).toBeNull();
      const body = await readFile(join(root, 'Lilka Harness Engineer', 'SKILL.md'), 'utf8');
      expect(body).toBe(skill?.promptTemplate);
      expect(skill?.files?.find((file) => file.path === 'SKILL.md')?.content).toBe(body);
      await mutations.update({ id: skill!.id, promptTemplate: '# Old native version' });
      await seed.runBootstrap();
      const upgraded = await query.execute('Lilka Harness Engineer', null);
      expect(upgraded?.id).toBe(skill?.id);
      expect(await readFile(join(root, 'projects', 'shadow-project', 'Lilka Harness Engineer', 'SKILL.md'), 'utf8')).toBe('# Custom project procedure');
      expect(upgraded?.promptTemplate).toBe(body);
      expect(await readFile(join(root, 'Lilka Harness Engineer', 'SKILL.md'), 'utf8')).toBe(body);
      expect(await db.getRepository(SkillEntity).count()).toBe(CORE_SKILL_DEFINITIONS.length + 1);
    } finally {
      await db.destroy();
      await rm(root, { recursive: true, force: true });
    }
  });
});

it('keeps skill grants stable across native assistant migration and repeated bootstrap', async () => {
  const { createLilkaSqliteDataSource } = await import('../../../../shared/lilka-sqlite-test-db');
  const { AgentEntity } = await import('@/server/lilka/agents/domain/entities/agent.entity');
  const { ProjectEntity } = await import('@/server/lilka/projects/domain/entities/project.entity');
  const { ToolCallPermissionEntity } = await import('@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity');
  const { ProjectLilkagentSeedService } = await import('@/server/lilka/agents/domain/services/project-lilkagent.seed.service');
  const { ToolCallPermissionKind } = await import('@/server/shared/enums/tools/tool-call-permission-kind.enum');
  const { randomUUID } = await import('node:crypto');
  const db = await createLilkaSqliteDataSource().initialize();
  const root = await mkdtemp(join(tmpdir(), 'lilka-native-project-skills-'));
  try {
    const logger = { info() {}, debug() {}, warn() {}, error() {} } as never;
    const filesystem = new SkillFilesystemAdapter(logger);
    Object.defineProperty(filesystem, 'skillsDir', { value: root });
    const mutations = new SkillMutationService(db, filesystem);
    const clone = new CloneSkillToProjectUseCase(mutations);
    const project = await db.getRepository(ProjectEntity).save({ id: randomUUID(), name: 'Migration fixture' });
    const agent = await db
      .getRepository(AgentEntity)
      .save({ name: 'lilkagent', scopeProjectId: project.id, systemPrompt: readFileSync('test/shared/fixtures/lilkagent-v5.prompt.txt', 'utf8') });
    const skills = await db
      .getRepository(SkillEntity)
      .save(CORE_SKILL_DEFINITIONS.map((definition) => ({ name: definition.name, description: definition.description, installationOrigin: 'system' })));
    for (const skill of skills) {
      await db.getRepository(SkillFileEntity).save({ skill: { id: skill.id }, path: 'SKILL.md', content: `# ${skill.name}` });
    }
    const skill = skills[0];
    const permissions = db.getRepository(ToolCallPermissionEntity);
    await permissions.save({ agentId: agent.id, kind: ToolCallPermissionKind.SKILL, skillId: skill.id });
    const service = new ProjectLilkagentSeedService(
      { info() {} } as never,
      { execute: (projectId: string) => db.getRepository(AgentEntity).findBy({ scopeProjectId: projectId }) } as never,
      {} as never,
      { execute: (id: string, data: object) => db.getRepository(AgentEntity).update(id, data) } as never,
      new QuerySkillByNameUseCase(logger, new SkillRepositoryAdapter(logger, db.getRepository(SkillEntity), db.getRepository(SkillFileEntity))),
      { execute: (permission: object) => permissions.save(permission) } as never,
      db,
      clone,
      undefined,
      permissions,
    );
    await service.ensureForProject(project.id);
    await service.ensureForProject(project.id);
    expect(await permissions.countBy({ agentId: agent.id })).toBe(CORE_SKILL_DEFINITIONS.length);
    const firstGrants = await permissions.findBy({ agentId: agent.id });
    const firstCopies = await db.getRepository(SkillEntity).findBy({ originProjectId: project.id });
    expect(firstCopies).toHaveLength(CORE_SKILL_DEFINITIONS.length);
    expect(new Set(firstCopies.map((copy) => copy.id))).toEqual(new Set(firstGrants.map((grant) => grant.skillId!)));
    expect(firstCopies.every((copy) => skills.some((source) => source.id === copy.clonedFromSkillId))).toBe(true);
    const otherProject = await db.getRepository(ProjectEntity).save({ id: randomUUID(), name: 'Second project' });
    const otherAgent = await db.getRepository(AgentEntity).save({
      name: 'lilkagent',
      scopeProjectId: otherProject.id,
      systemPrompt: readFileSync('test/shared/fixtures/lilkagent-v5.prompt.txt', 'utf8'),
    });
    await service.ensureForProject(otherProject.id);
    await service.ensureForProject(project.id);
    const otherCopies = await db.getRepository(SkillEntity).findBy({ originProjectId: otherProject.id });
    expect(otherCopies).toHaveLength(CORE_SKILL_DEFINITIONS.length);
    expect(otherCopies.every((copy) => !firstCopies.some((first) => first.id === copy.id))).toBe(true);
    expect(await permissions.countBy({ agentId: otherAgent.id })).toBe(CORE_SKILL_DEFINITIONS.length);
    expect(await db.getRepository(SkillEntity).countBy({ installationOrigin: 'system' })).toBe(CORE_SKILL_DEFINITIONS.length);
    expect((await db.getRepository(AgentEntity).findOneByOrFail({ id: agent.id })).injectSkillMarkdown).toBe(false);
    // A previous release already marked this assistant provisioned. Migrate only
    // the one surviving global grant, preserving all revoked defaults.
    await permissions.delete({ agentId: otherAgent.id });
    await permissions.save({ agentId: otherAgent.id, kind: ToolCallPermissionKind.SKILL, skillId: skills[1].id });
    await db.query('INSERT OR IGNORE INTO lilka_schema_migration(id, appliedAt, metadata) VALUES (?, CURRENT_TIMESTAMP, ?)', [
      `20261017-native-core-skills-v1:${otherAgent.id}`,
      '{}',
    ]);
    await service.ensureForProject(otherProject.id);
    await service.ensureForProject(otherProject.id);
    const migratedGrants = await permissions.findBy({ agentId: otherAgent.id });
    expect(migratedGrants).toHaveLength(1);
    expect(migratedGrants[0].skillId).toBe(otherCopies.find((copy) => copy.clonedFromSkillId === skills[1].id)!.id);
    expect(await db.getRepository(SkillEntity).countBy({ originProjectId: otherProject.id })).toBe(CORE_SKILL_DEFINITIONS.length);
    await permissions.delete({ agentId: agent.id });
    await service.ensureForProject(project.id);
    expect(await permissions.countBy({ agentId: agent.id })).toBe(0);
    expect(await db.getRepository(SkillEntity).countBy({ originProjectId: project.id })).toBe(CORE_SKILL_DEFINITIONS.length);
    const ownership = new AssignOrphansToDefaultProjectSeed(logger, { execute: async () => project } as never, db);
    await ownership.runBootstrap();
    await ownership.runBootstrap();
    const canonicalQuery = new QuerySkillByNameUseCase(
      logger,
      new SkillRepositoryAdapter(logger, db.getRepository(SkillEntity), db.getRepository(SkillFileEntity)),
    );
    const coreSeed = new CoreSkillsSeed(
      logger,
      new CreateSkillUseCase(logger, mutations),
      new UpdateSkillUseCase(logger, mutations),
      new CreateSkillFileUseCase(mutations),
      new UpdateSkillFileUseCase(mutations),
      canonicalQuery,
    );
    await coreSeed.runBootstrap();
    await coreSeed.runBootstrap();
    await service.ensureForProject(project.id);
    await service.ensureForProject(project.id);
    expect(await permissions.countBy({ agentId: agent.id })).toBe(0);
    expect(await db.getRepository(SkillEntity).countBy({ installationOrigin: 'system' })).toBe(CORE_SKILL_DEFINITIONS.length);
    expect(await db.getRepository(SkillEntity).countBy({ originProjectId: project.id })).toBe(CORE_SKILL_DEFINITIONS.length * 2);
    expect((await canonicalQuery.execute('Lilka Harness Engineer', undefined, true))?.originProjectId).toBe(project.id);
  } finally {
    await db.destroy();
    await rm(root, { recursive: true, force: true });
  }
});
