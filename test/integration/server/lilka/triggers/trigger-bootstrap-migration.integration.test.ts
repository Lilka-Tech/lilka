import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import * as path from 'node:path';
import { DataSource, IsNull } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { AssignOrphansToDefaultProjectSeed } from '@/server/lilka/projects/outbound/seed/assign-orphans-to-default-project.seed';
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

  it('does not mutate any orphan target during the default dry-run', async () => {
    const rows = await createLegacyRows();

    await seed.runBootstrap();

    expect((await dataSource.getRepository(AgentEntity).findOneByOrFail({ id: rows.agent.id })).scopeProjectId).toBeNull();
    expect((await dataSource.getRepository(AgencyEntity).findOneByOrFail({ id: rows.agency.id })).projectId).toBeNull();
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
});
