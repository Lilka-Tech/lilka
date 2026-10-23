import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { homedir } from 'node:os';
import { DataSource, IsNull } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { CreateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/create-agency.use-case';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { AssignOrphansToDefaultProjectSeed } from '@/server/lilka/projects/outbound/seed/assign-orphans-to-default-project.seed';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { SkillMutationService } from '@/server/lilka/skills/domain/services/skill-mutation.service';
import { SkillRepositoryAdapter } from '@/server/lilka/skills/outbound/adapters/skill.repository.adapter';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { LILKA_SQLITE_ENTITIES } from '../../../../shared/lilka-sqlite-test-db';

describe('trigger ownership bootstrap migration (SQLite)', () => {
  let dataSource: DataSource;
  let project: ProjectEntity;
  let seed: AssignOrphansToDefaultProjectSeed;

  beforeEach(async () => {
    dataSource = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [LILKA_SQLITE_ENTITIES],
      synchronize: true,
    }).initialize();
    project = await dataSource
      .getRepository(ProjectEntity)
      .save(dataSource.getRepository(ProjectEntity).create({ name: 'Default', linkedAgentIds: [], linkedAgencyIds: [] }));
    seed = new AssignOrphansToDefaultProjectSeed({ info() {} } as never, { execute: async () => project } as never, dataSource);
    delete process.env.LILKA_APPLY_TRIGGER_SCOPE_MIGRATION;
  });

  afterEach(async () => {
    delete process.env.LILKA_APPLY_TRIGGER_SCOPE_MIGRATION;
    await dataSource.destroy();
  });

  async function createLegacyRows() {
    const agent = await dataSource
      .getRepository(AgentEntity)
      .save(dataSource.getRepository(AgentEntity).create({ type: AgentType.INTERNAL, name: 'Legacy', description: 'Legacy agent' }));
    const agency = await dataSource
      .getRepository(AgencyEntity)
      .save(dataSource.getRepository(AgencyEntity).create({ name: 'Legacy agency', description: 'Legacy agency' }));
    project.linkedAgentIds = [agent.id];
    project.linkedAgencyIds = [agency.id];
    await dataSource.getRepository(ProjectEntity).save(project);
    const conversation = await dataSource
      .getRepository(ConversationEntity)
      .save(dataSource.getRepository(ConversationEntity).create({ title: 'Scoped', kind: 'chat' as never, projectId: project.id as never }));
    const trigger = await dataSource.getRepository(TriggerEntity).save(
      dataSource.getRepository(TriggerEntity).create({
        type: TriggerType.CRON,
        name: 'Legacy cron',
        agencyId: agency.id,
        agentId: agent.id,
        conversationId: conversation.id,
        cronExpression: '0 9 * * *',
        isActive: false,
      }),
    );
    return { agent, agency, trigger };
  }

  it('repairs ownership automatically while keeping trigger migration opt-in', async () => {
    const rows = await createLegacyRows();

    await seed.runBootstrap();

    expect((await dataSource.getRepository(AgentEntity).findOneByOrFail({ id: rows.agent.id })).scopeProjectId).toBe(project.id);
    expect((await dataSource.getRepository(AgencyEntity).findOneByOrFail({ id: rows.agency.id })).projectId).toBe(project.id);
    const trigger = await dataSource.getRepository(TriggerEntity).findOneByOrFail({ id: rows.trigger.id });
    expect(trigger.projectId).toBeNull();
    expect(trigger.isActive).toBe(false);
  });

  it('applies ownership once and remains invariant when applied twice', async () => {
    const rows = await createLegacyRows();
    process.env.LILKA_APPLY_TRIGGER_SCOPE_MIGRATION = 'true';

    await seed.runBootstrap();
    await seed.runBootstrap();

    expect(await dataSource.getRepository(AgentEntity).count({ where: { scopeProjectId: IsNull() } })).toBe(0);
    expect(await dataSource.getRepository(AgencyEntity).count({ where: { projectId: IsNull() } })).toBe(0);
    const trigger = await dataSource.getRepository(TriggerEntity).findOneByOrFail({ id: rows.trigger.id });
    expect(trigger.projectId).toBe(project.id);
    expect(trigger.isActive).toBe(false);
    expect(await dataSource.getRepository(TriggerEntity).count()).toBe(1);
  });
  it('moves native templates and preserves project copies, grants, links and unrelated owners across boots', async () => {
    const rows = await createLegacyRows();
    const other = await dataSource.getRepository(ProjectEntity).save({ name: 'Other project' });
    const unrelated = await dataSource
      .getRepository(AgentEntity)
      .save({ name: 'Other agent', description: 'Unchanged owner', type: AgentType.INTERNAL, scopeProjectId: other.id as never });
    const skills = dataSource.getRepository(SkillEntity);
    const native = await skills.save({ name: 'Native guide', description: 'Canonical template', installationOrigin: 'system' });
    const projectCopy = await skills.save({
      name: native.name,
      description: 'User edits stay intact',
      installationOrigin: 'local',
      originProjectId: project.id,
      clonedFromSkillId: native.id,
    });
    const custom = await skills.save({ name: 'Personal procedure', description: 'Legacy local guide', installationOrigin: 'local' });
    const files = dataSource.getRepository(SkillFileEntity);
    await files.save({ skill: { id: native.id }, path: 'SKILL.md', content: '# Native content' });
    await files.save({ skill: { id: projectCopy.id }, path: 'SKILL.md', content: '# User changes' });
    await dataSource.query('CREATE UNIQUE INDEX ownership_skill_name ON skill_entity(originProjectId, lower(trim(name))) WHERE originProjectId IS NOT NULL');
    await seed.runBootstrap();
    const snapshot = await skills.find({ order: { id: 'ASC' } });
    await seed.runBootstrap();
    expect(await skills.find({ order: { id: 'ASC' } })).toEqual(snapshot);
    expect(await skills.count({ where: { originProjectId: IsNull() } })).toBe(0);
    expect((await skills.findOneByOrFail({ id: native.id })).name).toBe('Native guide');
    expect((await skills.findOneByOrFail({ id: projectCopy.id })).name).toBe('Native guide (2)');
    expect((await skills.findOneByOrFail({ id: projectCopy.id })).description).toBe('User edits stay intact');
    expect((await skills.findOneByOrFail({ id: custom.id })).originProjectId).toBe(project.id);
    expect((await files.findOneByOrFail({ skill: { id: projectCopy.id } })).content).toBe('# User changes');
    expect((await dataSource.getRepository(AgentEntity).findOneByOrFail({ id: unrelated.id })).scopeProjectId).toBe(other.id);
    const repaired = await dataSource.getRepository(ProjectEntity).findOneByOrFail({ id: project.id });
    expect(repaired.linkedAgentIds).toContain(rows.agent.id);
    expect(repaired.linkedAgencyIds).toContain(rows.agency.id);
    const adapter = new SkillRepositoryAdapter({ debug() {} } as never, skills, files);
    expect((await adapter.findByName(native.name, undefined, true))?.id).toBe(native.id);
  });

  it('assigns new agents, agencies and skills without an explicit owner to the existing default', async () => {
    await dataSource.getRepository(ProjectEntity).update(project.id, { localFolderPath: homedir() });
    const logger = { info() {}, warn() {}, debug() {} } as never;
    const agents = dataSource.getRepository(AgentEntity);
    const createAgent = new CreateAgentUseCase(
      logger,
      {
        findByProjectId: (scopeProjectId: string) => agents.findBy({ scopeProjectId: scopeProjectId as never }),
        createAgent: (data: object) => agents.save(data),
      } as never,
      { assertSelectable: async () => undefined } as never,
      undefined,
      undefined,
      undefined,
      dataSource,
    );
    const agent = await createAgent.execute({ name: 'New custom agent', type: AgentType.INTERNAL });
    expect(agent.scopeProjectId).toBe(project.id);
    const agencies = dataSource.getRepository(AgencyEntity);
    const createAgency = new CreateAgencyUseCase(
      logger,
      {
        findByProjectId: (projectId: string) => agencies.findBy({ projectId: projectId as never }),
        create: (data: object) => agencies.save(data),
      } as never,
      { createVersion: async () => undefined } as never,
      { ensureTerminalSteps: async () => undefined } as never,
      undefined,
      dataSource,
    );
    const agency = await createAgency.execute({ name: 'New custom agency', description: 'Owned by default' });
    expect(agency.projectId).toBe(project.id);
    const mutations = new SkillMutationService(dataSource, {
      changeSkillDirectory: async (_input: unknown, commit: () => Promise<unknown>) => commit(),
    } as never);
    const skill = await mutations.create({ name: 'New local skill', description: 'Owned by default' });
    expect(skill.originProjectId).toBe(project.id);
    expect(await dataSource.getRepository(SkillFileEntity).count({ where: { skill: { id: skill.id } } })).toBe(2);
  });
});
