import { afterEach, describe, expect, it } from 'bun:test';
import { DataSource, EntitySchema, type Repository } from 'typeorm';
import { DeleteAgentUseCase } from '@/server/lilka/agents/domain/use-cases/delete-agent.use-case';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { AgentProjectLinkAdapter } from '@/server/lilka/projects/outbound/adapters/agent-project-link.adapter';
import { ProjectRepositoryAdapter } from '@/server/lilka/projects/outbound/adapters/project.repository.adapter';
import { TypeOrmProjectSnapshotUnitOfWorkAdapter } from '@/server/lilka/projects/outbound/adapters/typeorm-project-snapshot-unit-of-work.adapter';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';

type AgentRow = { id: string; name: string; type: string };
const AgentSchema = new EntitySchema<AgentRow>({
  name: 'DeleteAtomicityAgent',
  columns: { id: { type: String, primary: true }, name: { type: String }, type: { type: String } },
});

class FailingDeleteAgentAdapter {
  constructor(private readonly repository: Repository<AgentRow>) {}
  findAgentById(id: string) {
    return this.repository.findOneByOrFail({ id });
  }
  async deleteAgent(id: string) {
    const row = await this.repository.findOneByOrFail({ id });
    await this.repository.delete(id);
    throw Object.assign(new Error('injected delete failure'), { deleted: row });
  }
}

describe('DeleteAgentUseCase transaction boundary', () => {
  let dataSource: DataSource | undefined;
  afterEach(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  it('rolls membership back when deletion fails after unlink', async () => {
    dataSource = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [ProjectEntity, AgentSchema],
    }).initialize();
    const logger = { info: () => undefined, setContext: () => undefined, debug: () => undefined } as never;
    const projectRepo = new ProjectRepositoryAdapter(logger, dataSource.getRepository(ProjectEntity));
    const projectLink = new AgentProjectLinkAdapter(logger, projectRepo);
    const agentRepo = new FailingDeleteAgentAdapter(dataSource.getRepository(AgentSchema));
    const agentId = 'agent-1';
    const project = await dataSource.getRepository(ProjectEntity).save({ name: 'Project', visibility: ProjectVisibility.PRIVATE, linkedAgentIds: [agentId] });
    await dataSource.getRepository(AgentSchema).save({ id: agentId, name: 'User agent', type: AgentType.INTERNAL });
    const noReferences = { find: async () => [] } as never;
    const useCase = new DeleteAgentUseCase(
      logger,
      agentRepo as never,
      noReferences,
      noReferences,
      projectLink,
      new TypeOrmProjectSnapshotUnitOfWorkAdapter(dataSource),
    );

    await expect(useCase.execute(agentId as never)).rejects.toThrow('injected delete failure');

    expect(await dataSource.getRepository(AgentSchema).count()).toBe(1);
    expect((await dataSource.getRepository(ProjectEntity).findOneByOrFail({ id: project.id })).linkedAgentIds).toEqual([agentId]);
  });
});
