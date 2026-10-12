import { afterEach, describe, expect, it } from 'bun:test';
import { DataSource, EntitySchema, type Repository } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProjectSyncMappingEntity } from '@/server/lilka/projects/domain/entities/project-sync-mapping.entity';
import { HarnessRefResolverService } from '@/server/lilka/projects/domain/services/harness-ref-resolver.service';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';
import { ProjectRepositoryAdapter } from '@/server/lilka/projects/outbound/adapters/project.repository.adapter';
import { TypeOrmProjectSnapshotUnitOfWorkAdapter } from '@/server/lilka/projects/outbound/adapters/typeorm-project-snapshot-unit-of-work.adapter';
import { TypeOrmProjectSyncMappingRepository } from '@/server/lilka/projects/outbound/adapters/typeorm-project-sync-mapping.repository';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { EMPTY_PROJECT_SNAPSHOT } from '@/server/shared/schemas/project-snapshot.schema';

type ProjectRow = { id: string; name: string };
type AgentRow = { id: string; projectId: string; name: string };

const ProjectSchema = new EntitySchema<ProjectRow>({
  name: 'AtomicityTestProject',
  columns: { id: { type: String, primary: true }, name: { type: String } },
});
const AgentSchema = new EntitySchema<AgentRow>({
  name: 'AtomicityTestAgent',
  columns: { id: { type: String, primary: true }, projectId: { type: String }, name: { type: String } },
});

class InjectedSnapshotApplyContext {
  constructor(
    private readonly projects: Repository<ProjectRow>,
    private readonly agents: Repository<AgentRow>,
  ) {}

  async applyWithInjectedFailure(): Promise<void> {
    await this.projects.save({ id: 'project-1', name: 'partially imported project' });
    await this.agents.save({ id: 'agent-1', projectId: 'project-1', name: 'partially imported agent' });
    throw new Error('injected failure after cross-aggregate writes');
  }
}

class SqliteAgentAdapter {
  constructor(private readonly repository: Repository<AgentRow>) {}
  async createAgent(data: { name: string; scopeProjectId: string }) {
    return this.repository.save({ id: crypto.randomUUID(), projectId: data.scopeProjectId, name: data.name });
  }
  async updateAgent(id: string, data: { name?: string; scopeProjectId?: string }) {
    if (data.name || data.scopeProjectId) {
      await this.repository.update(id, { ...(data.scopeProjectId ? { projectId: data.scopeProjectId } : {}), ...(data.name ? { name: data.name } : {}) });
    }
    return this.repository.findOneByOrFail({ id });
  }
  async findAgentById(id: string) {
    const row = await this.repository.findOneByOrFail({ id });
    return { ...row, scopeProjectId: row.projectId };
  }
}

class FailingProjectAdapter extends ProjectRepositoryAdapter {
  private writes = 0;
  override async update(id: string, data: Partial<ProjectEntity>): Promise<void> {
    await super.update(id, data);
    this.writes++;
    if (this.writes === 2) throw new Error('injected late apply failure');
  }
}

describe('ApplyProjectSnapshot transaction boundary', () => {
  let dataSource: DataSource | undefined;

  afterEach(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
  });

  it('rolls back every repository write when a later aggregate operation fails', async () => {
    dataSource = await new DataSource({ type: 'sqlite', database: ':memory:', synchronize: true, entities: [ProjectSchema, AgentSchema] }).initialize();
    const projectRepository = dataSource.getRepository(ProjectSchema);
    const agentRepository = dataSource.getRepository(AgentSchema);
    const context = new InjectedSnapshotApplyContext(projectRepository, agentRepository);
    const unitOfWork = new TypeOrmProjectSnapshotUnitOfWorkAdapter(dataSource);

    await expect(unitOfWork.run(context, (transactional) => transactional.applyWithInjectedFailure())).rejects.toThrow(
      'injected failure after cross-aggregate writes',
    );

    expect(await projectRepository.count()).toBe(0);
    expect(await agentRepository.count()).toBe(0);
  });

  it('rolls back the real snapshot use case, project/mapping adapters and late cross-adapter writes', async () => {
    dataSource = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [ProjectEntity, ProjectSyncMappingEntity, AgentSchema],
    }).initialize();
    const logger = {
      info: () => undefined,
      error: () => undefined,
      setContext: () => undefined,
      debug: () => undefined,
      warn: () => undefined,
      trace: () => undefined,
    } as never;
    const projects = new FailingProjectAdapter(logger, dataSource.getRepository(ProjectEntity));
    const mappings = new TypeOrmProjectSyncMappingRepository(dataSource.getRepository(ProjectSyncMappingEntity));
    const refs = new HarnessRefResolverService(mappings);
    const unitOfWork = new TypeOrmProjectSnapshotUnitOfWorkAdapter(dataSource);
    const project = await dataSource.getRepository(ProjectEntity).save({ name: 'Before', visibility: ProjectVisibility.PRIVATE });
    const agents = new SqliteAgentAdapter(dataSource.getRepository(AgentSchema));
    const unused = {} as never;
    const skills = { find: async () => [], findOne: async () => null, create: (value: unknown) => value } as never;
    const useCase = new ApplyProjectSnapshotUseCase(
      logger,
      projects,
      agents as never,
      unused,
      unused,
      unused,
      unused,
      unused,
      refs,
      unused,
      skills,
      unused,
      unused,
      unused,
      unused,
      unused,
      unused,
      unused,
      unused,
      undefined,
      unitOfWork,
    );
    const snapshot = {
      ...EMPTY_PROJECT_SNAPSHOT,
      meta: { ...EMPTY_PROJECT_SNAPSHOT.meta, name: 'After', linkedAgentRefs: ['agent:source'] },
      harness: {
        ...EMPTY_PROJECT_SNAPSHOT.harness,
        agents: [
          {
            ref: 'agent:source',
            name: 'Imported',
            description: 'agent',
            type: AgentType.INTERNAL,
            toolUseMode: AgentCapabilityMode.DISCOVERY,
            skillUseMode: AgentCapabilityMode.DISCOVERY,
            mcpUseMode: AgentCapabilityMode.DISCOVERY,
          },
        ],
      },
    };

    await expect(useCase.execute(project.id, snapshot as never)).rejects.toThrow('injected late apply failure');

    expect(await dataSource.getRepository(AgentSchema).count()).toBe(0);
    expect(await dataSource.getRepository(ProjectSyncMappingEntity).count()).toBe(0);
    expect((await dataSource.getRepository(ProjectEntity).findOneByOrFail({ id: project.id })).name).toBe('Before');
  });

  it('atomically reserves one persistent copy lineage under concurrent requests', async () => {
    dataSource = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      synchronize: true,
      entities: [ProjectSyncMappingEntity],
    }).initialize();
    const repository = new TypeOrmProjectSyncMappingRepository(dataSource.getRepository(ProjectSyncMappingEntity));
    const first = new HarnessRefResolverService(repository);
    const second = new HarnessRefResolverService(repository);

    const [a, b] = await Promise.all([
      first.reserveCopy('project-1', 'agent', 'copy-agent:source'),
      second.reserveCopy('project-1', 'agent', 'copy-agent:source'),
    ]);
    expect([a, b].filter((reservation) => reservation.ownerToken)).toHaveLength(1);
    const owner = a.ownerToken ? first : second;
    await owner.registerMapping({
      projectId: 'project-1',
      entityType: 'agent',
      harnessRef: 'copy-agent:source',
      localId: '00000000-0000-4000-8000-000000000099',
      remoteRef: 'source',
    });
    expect(await (a.ownerToken ? second : first).waitForCopy('project-1', 'copy-agent:source')).toBe('00000000-0000-4000-8000-000000000099');
    expect(await dataSource.getRepository(ProjectSyncMappingEntity).count()).toBe(1);
  });
});
