import { describe, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableManifestSchema } from '@/server/lilka/harness/portable/portable-manifest.schema';
import { PortableManifestStore } from '@/server/lilka/harness/portable/portable-manifest.store';
import { PortableConfigurationImportService } from '@/server/lilka/harness/portable-resources/portable-configuration-import.service';
import { PortableConfigurationProjectionService } from '@/server/lilka/harness/portable-resources/portable-configuration-projection.service';
import { PortableConfigurationReconciliationService } from '@/server/lilka/harness/portable-resources/portable-configuration-reconciliation.service';
import { PortableConfigurationStore } from '@/server/lilka/harness/portable-resources/portable-configuration-store.service';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';
import { BuildProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/build-project-snapshot.use-case';
import { ApplyProjectSnapshotInputSchema, ReconcileHarnessInputSchema } from '@/server/lilka/projects/inbound/dtos/project.dto';
import { ProjectRouter } from '@/server/lilka/projects/inbound/routers/project.router';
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

function createBuildUseCase(
  agentOverrides: Record<string, unknown> = {},
  options: { behaviorSettings?: Array<{ behaviorKey: string; enabled: boolean; prompts: Record<string, string> }> } = {},
) {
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
    { find: async () => options.behaviorSettings ?? [] }, // behaviorSettings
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
  const savedBehaviors: Array<Record<string, unknown>> = [];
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
    {
      findOne: async () => null,
      create: (value: unknown) => value,
      save: async (value: Record<string, unknown>) => {
        savedBehaviors.push(value);
        return value;
      },
    }, // behaviorSettings
    undefined, // behaviorHookBindings
    undefined, // systemBehaviors
    undefined, // behaviorHooks
    undefined, // guides
    undefined, // skillMutations
    { find: async () => options.localDecisionModels ?? [] } as any, // decisionModels
  ) as any;
  return { useCase, created, savedBehaviors };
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

// CRU-08: the explicit policy uses portable identities per configured engine, not backend kind.
const secondDecisionId = '00000000-0000-4000-8000-000000000004';
const targetDecisionId = '00000000-0000-4000-8000-000000000005';
const secondTargetDecisionId = '00000000-0000-4000-8000-000000000006';

function cognitiveSource() {
  const source = createBuildUseCase(
    {},
    {
      behaviorSettings: [
        {
          behaviorKey: 'tool-routing',
          enabled: true,
          prompts: {
            executorKind: 'decision',
            decisionModelId: fakeDecisionModelId,
            engineRefs: `decision:${secondDecisionId}`,
            fallbackOn: 'error',
          },
        },
      ],
    },
  );
  source.decisionModels = {
    find: async () => [
      { id: fakeDecisionModelId, name: 'Primary', backendKind: 'fake', externalModelId: 'same-external', config: { apiKey: 'NEVER_EXPORT_CONFIG' } },
      { id: secondDecisionId, name: 'Fallback', backendKind: 'fake', externalModelId: 'same-external', config: { apiKey: 'NEVER_EXPORT_CONFIG' } },
    ],
  };
  return source;
}

it('exports two same-backend policy engines with distinct portable references and no backend configuration (CRU-08)', async () => {
  const snapshot = await cognitiveSource().execute(projectId);
  expect(snapshot.harness.decisionModels).toEqual([
    { ref: `decision-model:${fakeDecisionModelId}`, name: 'Primary', backendKind: 'fake', externalModelId: 'same-external' },
    { ref: `decision-model:${secondDecisionId}`, name: 'Fallback', backendKind: 'fake', externalModelId: 'same-external' },
  ]);
  const toolRouting = snapshot.harness.behaviors.find((behavior) => behavior.key === 'tool-routing');
  expect(toolRouting?.prompts).toMatchObject({
    decisionModelId: fakeDecisionModelId,
    engineRefs: `decision:${secondDecisionId}`,
    fallbackOn: 'error',
  });
  expect(JSON.stringify(snapshot)).not.toContain('NEVER_EXPORT_CONFIG');
  expect(JSON.stringify(snapshot.harness.decisionModels)).not.toContain('config');
});

it('remaps both same-backend policy engines explicitly and strips transport metadata (CRU-08)', async () => {
  const snapshot = await cognitiveSource().execute(projectId);
  const { useCase, savedBehaviors } = createApplyUseCase({
    localDecisionModels: [
      { id: targetDecisionId, backendKind: 'fake' },
      { id: secondTargetDecisionId, backendKind: 'fake' },
    ],
  });
  await useCase.execute(projectId, snapshot, {
    decisionBindings: { [`decision-model:${fakeDecisionModelId}`]: targetDecisionId, [`decision-model:${secondDecisionId}`]: secondTargetDecisionId },
  });
  const toolRouting = savedBehaviors.find((behavior) => behavior.behaviorKey === 'tool-routing');
  expect(toolRouting?.prompts).toMatchObject({
    decisionModelId: targetDecisionId,
    engineRefs: `decision:${secondTargetDecisionId}`,
    fallbackOn: 'error',
  });
  expect(JSON.stringify(toolRouting?.prompts)).not.toContain(fakeDecisionModelId);
  expect(JSON.stringify(toolRouting?.prompts)).not.toContain(secondDecisionId);
});

it('never resolves a missing policy engine by backend kind, and rejects collapsed explicit bindings before writes (CRU-05/08)', async () => {
  const snapshot = await cognitiveSource().execute(projectId);
  const { useCase, created } = createApplyUseCase({ localDecisionModels: [{ id: targetDecisionId, backendKind: 'fake' }] });
  let writes = 0;
  useCase.projects.update = async () => {
    writes++;
  };
  await expect(useCase.execute(projectId, snapshot)).rejects.toThrow('requires a local binding');
  await expect(
    useCase.execute(projectId, snapshot, {
      decisionBindings: { [`decision-model:${fakeDecisionModelId}`]: targetDecisionId, [`decision-model:${secondDecisionId}`]: targetDecisionId },
    }),
  ).rejects.toThrow('cannot share a local binding');
  expect(writes).toBe(0);
  expect(created).toEqual([]);
});

it('rejects unavailable cognitive engines on export and missing policy requirements on import (CRU-05/08)', async () => {
  const builder = cognitiveSource();
  const snapshot = await builder.execute(projectId);
  builder.decisionModels.find = async () => [];
  await expect(builder.execute(projectId)).rejects.toThrow('unavailable for export');
  delete snapshot.harness.decisionModels;
  const { useCase, created } = createApplyUseCase();
  await expect(useCase.execute(projectId, snapshot)).rejects.toThrow('cognitive decision engine ref is missing');
  expect(created).toEqual([]);
});

it('accepts exact existing decision UUIDs while preserving absent/null legacy policy (CRU-01/08)', async () => {
  const snapshot = await cognitiveSource().execute(projectId);
  const { useCase, savedBehaviors } = createApplyUseCase({
    localDecisionModels: [
      { id: fakeDecisionModelId, backendKind: 'fake' },
      { id: secondDecisionId, backendKind: 'fake' },
    ],
  });
  await useCase.execute(projectId, snapshot);
  const toolRouting = savedBehaviors.find((behavior) => behavior.behaviorKey === 'tool-routing');
  expect(toolRouting?.prompts).toMatchObject({
    decisionModelId: fakeDecisionModelId,
    engineRefs: `decision:${secondDecisionId}`,
  });
  const legacy = await createBuildUseCase().execute(projectId);
  expect(legacy.harness.behaviors).toEqual([]);
  const target = createApplyUseCase();
  await target.useCase.execute(projectId, legacy);
  expect(target.created[0].cognitivePolicy).toBeNull();
});

it('exports models and ACPs used only in policy routes and denied lists, without authentication material (CRU-08)', async () => {
  const modelId = '00000000-0000-4000-8000-000000000011';
  const acpId = '00000000-0000-4000-8000-000000000012';
  const deniedModelId = '00000000-0000-4000-8000-000000000013';
  const builder = createBuildUseCase(
    {},
    {
      behaviorSettings: [
        {
          behaviorKey: 'generation-auxiliary',
          enabled: true,
          prompts: { executorKind: 'model', modelId, engineRefs: `acp:${acpId}` },
        },
        { behaviorKey: 'engine-denylist', enabled: true, prompts: { deniedRefs: `model:${deniedModelId}` } },
      ],
    },
  );
  const provider = { id: '00000000-0000-4000-8000-000000000014', name: 'Local', baseUrl: 'http://localhost:1234', apiKey: 'NEVER_EXPORT_KEY' };
  builder.modelsRepository = {
    findByIds: async (ids: string[]) => ids.map((id) => ({ id, name: id, provider, supportsTools: true, supportsStreaming: true })),
  };
  builder.providersRepository = { findById: async () => provider };
  builder.cognitiveAcpProviders = {
    findOneBy: async () => ({ id: acpId, name: 'ACP', command: 'NEVER_EXPORT_COMMAND', envData: { secret: 'NEVER_EXPORT_ENV' } }),
  };
  const snapshot = await builder.execute(projectId);
  expect(snapshot.harness.models.map((model: any) => model.ref)).toEqual([`model:${modelId}`, `model:${deniedModelId}`]);
  expect(snapshot.harness.acpProviders).toEqual([{ ref: `acp-provider:${acpId}`, name: 'ACP' }]);
  const denylist = snapshot.harness.behaviors.find((behavior) => behavior.key === 'engine-denylist');
  expect(denylist?.prompts.deniedRefs).toBe(`model:${deniedModelId}`);
  expect(JSON.stringify(snapshot)).not.toContain('NEVER_EXPORT');
});

it('applies explicit policy engine bindings through the project API contract and router (CRU-08/25)', async () => {
  const snapshot = await cognitiveSource().execute(projectId);
  const decisionBindings = { [`decision-model:${fakeDecisionModelId}`]: targetDecisionId, [`decision-model:${secondDecisionId}`]: secondTargetDecisionId };
  const data = ApplyProjectSnapshotInputSchema.parse(JSON.parse(JSON.stringify({ projectId, snapshot, decisionBindings })));
  const target = createApplyUseCase({
    localDecisionModels: [
      { id: targetDecisionId, backendKind: 'fake' },
      { id: secondTargetDecisionId, backendKind: 'fake' },
    ],
  });
  await ProjectRouter.prototype.applyProjectSnapshot.call(
    { logger, applyProjectSnapshotUseCase: target.useCase, toProjectDetail: (project: unknown) => project } as any,
    data,
  );
  const toolRouting = target.savedBehaviors.find((behavior) => behavior.behaviorKey === 'tool-routing');
  expect(toolRouting?.prompts).toMatchObject({
    decisionModelId: targetDecisionId,
    engineRefs: `decision:${secondTargetDecisionId}`,
  });
  expect(ReconcileHarnessInputSchema.parse({ projectId, decisionBindings }).decisionBindings).toEqual(decisionBindings);
  expect(ApplyProjectSnapshotInputSchema.safeParse({ projectId, snapshot, decisionBindings: { 'decision-model:fake': targetDecisionId } }).success).toBe(false);
  expect(ReconcileHarnessInputSchema.safeParse({ projectId, decisionBindings: { [`decision-model:${fakeDecisionModelId}`]: 'missing' } }).success).toBe(false);
});

it('describes missing decision bindings explicitly and recognizes only exact local identities (CRU-05/08)', async () => {
  const snapshot = await cognitiveSource().execute(projectId);
  const target = createApplyUseCase({
    localDecisionModels: [
      { id: fakeDecisionModelId, backendKind: 'fake' },
      { id: targetDecisionId, backendKind: 'fake' },
    ],
  });
  const descriptions = await target.useCase.describeDecisionBindings(projectId, snapshot.harness.decisionModels!);
  expect(descriptions.map((item: any) => item.localId)).toEqual([fakeDecisionModelId, null]);
});

it('imports standalone portable Agents into a fresh project, preserving two shared distinct decision engines (CRU-08)', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-policy-standalone-'));
  try {
    const snapshot = await cognitiveSource().execute(projectId);
    snapshot.harness.agents.push({ ...structuredClone(snapshot.harness.agents[0]), ref: 'agent:second', name: 'Second agent' });
    const fs = new PortableFilesystem();
    const store = new PortableConfigurationStore(fs);
    const projection = new PortableConfigurationProjectionService(store);
    const imports = new PortableConfigurationImportService(fs);
    const reconciliation = new PortableConfigurationReconciliationService(imports, projection, new PortableManifestStore(fs), fs);
    await projection.project(root, snapshot);
    const files = await imports.inspect(root);
    const agents = files.filter((value) => value.kind === 'agent');
    expect(agents).toHaveLength(2);
    for (const agent of agents) expect(agent.document.config.decisionRequirements).toEqual(snapshot.harness.decisionModels!);
    expect(JSON.stringify(agents)).not.toContain('NEVER_EXPORT_CONFIG');
    const manifest = PortableManifestSchema.parse({
      schemaVersion: 1,
      project: { id: projectId },
      migration: { source: null, sourceVersion: null, migratedAt: null, backupPath: null, incomplete: false },
      checkpoint: { reconciledAt: null, revision: 0 },
    });
    const imported = await reconciliation.reconcile(root, ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT), manifest);
    expect(imported.conflicts).toEqual([]);
    expect(await reconciliation.inspectDecisionRequirements(root)).toEqual(snapshot.harness.decisionModels);
    expect(imported.snapshot.harness.decisionModels).toEqual(snapshot.harness.decisionModels);
    const target = createApplyUseCase({
      localDecisionModels: [
        { id: targetDecisionId, backendKind: 'fake' },
        { id: secondTargetDecisionId, backendKind: 'fake' },
      ],
    });
    imported.snapshot.harness.behaviors = snapshot.harness.behaviors;
    await target.useCase.execute(projectId, imported.snapshot, {
      decisionBindings: { [`decision-model:${fakeDecisionModelId}`]: targetDecisionId, [`decision-model:${secondDecisionId}`]: secondTargetDecisionId },
    });
    expect(target.created).toHaveLength(2);
    for (const _agent of target.created) {
      const toolRouting = target.savedBehaviors.find((behavior) => behavior.behaviorKey === 'tool-routing');
      expect(toolRouting?.prompts).toMatchObject({
        decisionModelId: targetDecisionId,
        engineRefs: `decision:${secondTargetDecisionId}`,
      });
    }
    const second = await store.readAgent(root, 'second');
    const requirements = structuredClone(second.config.decisionRequirements!);
    requirements[0].externalModelId = 'conflicting-source';
    await store.writeAgent(root, { ...second, config: { ...second.config, decisionRequirements: requirements } });
    await expect(reconciliation.reconcile(root, ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT), manifest)).rejects.toThrow(
      'Conflicting cognitive decision requirement',
    );
    await store.writeAgent(root, {
      ...second,
      config: { ...second.config, decisionRequirements: [{ ...requirements[0], config: { token: 'secret' } } as any] },
    });
    await expect(store.readAgent(root, 'second')).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
