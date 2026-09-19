import { describe, expect, it } from 'bun:test';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';
import { BuildProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/build-project-snapshot.use-case';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { EMPTY_PROJECT_SNAPSHOT, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

const logger = { info: () => undefined, debug: () => undefined } as any;
const projectId = '00000000-0000-4000-8000-000000000001';
const agentId = '00000000-0000-4000-8000-000000000002';
const fakeDecisionModelId = '00000000-0000-4000-8000-000000000003';

function createBuildUseCase(agentOverrides: Record<string, unknown> = {}) {
  const agent = {
    id: agentId,
    name: 'Agent with System 1',
    description: 'Fast decision model configured',
    type: AgentType.INTERNAL,
    toolUseMode: AgentCapabilityMode.DIRECT,
    skillUseMode: AgentCapabilityMode.DIRECT,
    mcpUseMode: AgentCapabilityMode.DIRECT,
    toolCallPermissions: [],
    ...agentOverrides,
  };
  return new BuildProjectSnapshotUseCase(
    logger,
    {
      findById: async () => ({
        id: projectId,
        name: 'Project',
        emoji: null,
        description: null,
        visibility: ProjectVisibility.SHARED,
        linkedAgentIds: [agentId],
        linkedAgencyIds: [],
      }),
    },
    { findAgentsByIds: async () => [agent] },
    { findAgenciesByIds: async () => [] },
    { findAllByProjectId: async () => [] },
    { findAllCommands: async () => [] },
    {
      findByIds: async () => [],
      findByOriginProjectId: async () => [],
      findAll: async () => [],
    },
    {
      findByIds: async () => [],
      findByOriginProjectId: async () => [],
      findAll: async () => [],
    },
    {
      legacyEventAliases: async () => ({}),
      getOrCreateHarnessRef: async (_projectId: string, type: string, id: string) => `${type}:${id}`,
    },
    { find: async () => [] },
    {
      find: async () => [],
      createQueryBuilder: () => ({
        where: () => ({ getMany: async () => [] }),
      }),
    },
    {
      find: async () => [],
      createQueryBuilder: () => ({
        where: () => ({ getMany: async () => [] }),
      }),
    },
    {
      createQueryBuilder: () => ({
        where: () => ({
          orderBy: () => ({ addOrderBy: () => ({ getMany: async () => [] }) }),
        }),
      }),
    },
    { find: async () => [] },
    { find: async () => [] },
    { find: async () => [] },
    undefined, // agencyVersionRepository
    undefined, // syncProjectGitOriginsUseCase
    undefined, // modelsRepository
    undefined, // providersRepository
    undefined, // plugins
    undefined, // customTools
    undefined, // customToolPacks
    undefined, // workspaceSnapshots
    undefined, // behaviorSettings
    undefined, // behaviorHooks
    undefined, // messages
    undefined, // guides
    { find: async () => [{ id: fakeDecisionModelId, backendKind: 'fake' }] }, // decisionModels
  ) as any;
}

describe('project snapshot decision fields (System 1) — export', () => {
  it('exports decisionModelRef by backend kind (not the source-installation UUID), plus mode and policy', async () => {
    const useCase = createBuildUseCase({
      decisionModelId: fakeDecisionModelId,
      decisionMode: DecisionMode.SHADOW,
      decisionPolicy: { minConfidence: 0.7 },
    });
    const snapshot = await useCase.execute(projectId);
    expect(snapshot.harness.agents[0]).toMatchObject({
      decisionModelRef: 'decision-model:fake',
      decisionMode: 'shadow',
      decisionPolicy: { minConfidence: 0.7 },
    });
  });

  it('exports a "none" agent (no decision model) without inventing a reference', async () => {
    const useCase = createBuildUseCase({
      decisionModelId: null,
      decisionMode: DecisionMode.NONE,
      decisionPolicy: null,
    });
    const snapshot = await useCase.execute(projectId);
    expect(snapshot.harness.agents[0]).toMatchObject({
      decisionModelRef: null,
      decisionMode: 'none',
      decisionPolicy: null,
    });
  });

  it('exports decisionModelRef as null when the decision model catalog cannot resolve the source id', async () => {
    const useCase = createBuildUseCase({
      decisionModelId: fakeDecisionModelId,
      decisionMode: DecisionMode.AUTHORITY,
      decisionPolicy: null,
    });
    useCase.decisionModels = { find: async () => [] };
    const snapshot = await useCase.execute(projectId);
    expect(snapshot.harness.agents[0].decisionModelRef).toBeNull();
  });
});

function createApplyUseCase(options: { localDecisionModels?: Array<{ id: string; backendKind: string }> } = {}) {
  const created: Array<Record<string, unknown>> = [];
  const project: any = { id: projectId, remoteVersion: 1 };
  const entityRepo = {
    create: (value: any) => value,
    save: async (value: any) => value,
    find: async () => [],
    findOne: async () => null,
  };
  const agentRepository = {
    createAgent: async (data: any) => {
      created.push(data);
      return { ...data, id: 'agent-copy' };
    },
    updateAgent: async (id: string, data: any) => ({ ...data, id }),
    findAgentById: async () => {
      throw new Error('not found');
    },
  };
  const refs = {
    resolveMappedLocalId: async () => null,
    registerMapping: async () => undefined,
  };
  const useCase = new ApplyProjectSnapshotUseCase(
    { info: () => undefined, debug: () => undefined, warn: () => undefined } as any, // logger
    {
      findById: async () => project,
      findAll: async () => [project],
      update: async (_id: string, data: any) => Object.assign(project, data),
    } as any, // projects
    agentRepository as any, // agents
    {} as any, // agencies
    {} as any, // steps
    {} as any, // conversations
    {} as any, // commands
    {} as any, // mcps
    refs as any, // refs
    entityRepo as any, // messages
    entityRepo as any, // skills
    entityRepo as any, // skillFiles
    entityRepo as any, // recordings
    entityRepo as any, // triggers
    entityRepo as any, // improvements
    entityRepo as any, // tasks
    entityRepo as any, // comments
    entityRepo as any, // traces
    {} as any, // agencyFinalStepService
    undefined, // createAgencyVersion
    undefined, // unitOfWork (stays undefined: exercises the direct, non-transactional apply path)
    undefined, // agencyVersions
    undefined, // models
    undefined, // providers
    undefined, // plugins
    undefined, // customTools
    undefined, // toolGroups
    undefined, // customToolRevisions
    undefined, // customToolPacks
    undefined, // customToolApprovals
    undefined, // workspaceSnapshots
    undefined, // acpProviders
    undefined, // registryBindings
    undefined, // behaviorSettings
    undefined, // behaviorHookBindings
    undefined, // systemBehaviors
    undefined, // behaviorHooks
    undefined, // guides
    undefined, // skillMutations
    { find: async () => options.localDecisionModels ?? [] } as any, // decisionModels
  ) as any;
  return { useCase, created };
}

describe('project snapshot decision fields (System 1) — import', () => {
  it('resolves decisionModelRef against the local seeded catalog by backend kind', async () => {
    const { useCase, created } = createApplyUseCase({
      localDecisionModels: [{ id: 'local-fake-id', backendKind: 'fake' }],
    });
    const snapshot = {
      ...EMPTY_PROJECT_SNAPSHOT,
      meta: {
        ...EMPTY_PROJECT_SNAPSHOT.meta,
        name: 'Imported',
        linkedAgentRefs: ['agent:source'],
      },
      harness: {
        ...EMPTY_PROJECT_SNAPSHOT.harness,
        agents: [
          {
            ref: 'agent:source',
            name: 'Imported agent',
            description: 'desc',
            type: AgentType.INTERNAL,
            toolUseMode: AgentCapabilityMode.DIRECT,
            skillUseMode: AgentCapabilityMode.DIRECT,
            mcpUseMode: AgentCapabilityMode.DIRECT,
            mcpRefs: [],
            skillRefs: [],
            toolPermissionRefs: [],
            decisionModelRef: 'decision-model:fake',
            decisionMode: 'shadow',
            decisionPolicy: { minConfidence: 0.8 },
          },
        ],
      },
    };

    await useCase.execute(projectId, snapshot as any);

    expect(created[0]).toMatchObject({
      decisionModelId: 'local-fake-id',
      decisionMode: 'shadow',
      decisionPolicy: { minConfidence: 0.8 },
    });
  });

  it('never assigns a decision backend when the referenced backend kind is not locally seeded', async () => {
    const { useCase, created } = createApplyUseCase({
      localDecisionModels: [],
    });
    const snapshot = {
      ...EMPTY_PROJECT_SNAPSHOT,
      meta: {
        ...EMPTY_PROJECT_SNAPSHOT.meta,
        name: 'Imported',
        linkedAgentRefs: ['agent:source'],
      },
      harness: {
        ...EMPTY_PROJECT_SNAPSHOT.harness,
        agents: [
          {
            ref: 'agent:source',
            name: 'Imported agent',
            description: 'desc',
            type: AgentType.INTERNAL,
            toolUseMode: AgentCapabilityMode.DIRECT,
            skillUseMode: AgentCapabilityMode.DIRECT,
            mcpUseMode: AgentCapabilityMode.DIRECT,
            mcpRefs: [],
            skillRefs: [],
            toolPermissionRefs: [],
            decisionModelRef: 'decision-model:jev',
            decisionMode: 'authority',
            decisionPolicy: null,
          },
        ],
      },
    };

    await useCase.execute(projectId, snapshot as any);

    expect(created[0]).toMatchObject({ decisionModelId: null });
  });

  it('imports a legacy (pre-System 1) agent snapshot with no decision fields as "none"', async () => {
    const { useCase, created } = createApplyUseCase();
    const snapshot = {
      ...EMPTY_PROJECT_SNAPSHOT,
      meta: {
        ...EMPTY_PROJECT_SNAPSHOT.meta,
        name: 'Imported',
        linkedAgentRefs: ['agent:source'],
      },
      harness: {
        ...EMPTY_PROJECT_SNAPSHOT.harness,
        agents: [
          {
            ref: 'agent:source',
            name: 'Legacy agent',
            description: 'desc',
            type: AgentType.INTERNAL,
            toolUseMode: AgentCapabilityMode.DIRECT,
            skillUseMode: AgentCapabilityMode.DIRECT,
            mcpUseMode: AgentCapabilityMode.DIRECT,
            mcpRefs: [],
            skillRefs: [],
            toolPermissionRefs: [],
          },
        ],
      },
    };

    await useCase.execute(projectId, snapshot as any);

    expect(created[0]).toMatchObject({
      decisionModelId: null,
      decisionMode: 'none',
      decisionPolicy: null,
    });
  });
});

it.each(Object.values(ExecutionStrategy))('round-trips %s through snapshot export/import (CRP-17)', async (executionStrategy) => {
  const builder = createBuildUseCase({ executionStrategy, decisionModelId: fakeDecisionModelId, decisionMode: DecisionMode.AUTHORITY });
  const snapshot = await builder.execute(projectId);
  expect(snapshot.harness.agents[0].executionStrategy).toBe(executionStrategy);
  const { useCase, created } = createApplyUseCase({ localDecisionModels: [{ id: 'local-fake-id', backendKind: 'fake' }] });
  await useCase.execute(projectId, snapshot);
  expect(created[0]).toMatchObject({ executionStrategy, decisionModelId: 'local-fake-id' });
});

it('rejects an unknown strategy in a project snapshot before import (CRP-17)', async () => {
  const snapshot = await createBuildUseCase().execute(projectId);
  snapshot.harness.agents[0].executionStrategy = 'invented';
  expect(ProjectSnapshotSchema.safeParse(snapshot).success).toBe(false);
});
