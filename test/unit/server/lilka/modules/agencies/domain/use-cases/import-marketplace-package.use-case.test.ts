import { describe, expect, it } from 'bun:test';
import { ImportMarketplacePackageUseCase } from '@/server/lilka/agencies/domain/use-cases/import-marketplace-package.use-case';
import { CONTEXT_COMPRESSOR_IO_PROFILE_V1 } from '@/server/lilka/agents/outbound/seed/context-compressor-agent.seed';
import { emptyDecisionGraphFallback, type LegacyDecisionGraph } from '@/server/shared/types/decision-graph-legacy';

const projectId = 'project-1';
const generativeModel = { id: 'generative-local', name: 'Local generative', interactionKind: 'generative', supportsTools: true };
const projectRepository = {
  findById: async (id: string) => ({ id, name: 'Test Project' }),
} as never;
const agencyRepository = {
  findByProjectId: async () => [],
  update: async () => ({}),
} as never;
const importInput = (packageJson: Record<string, unknown>) => ({ packageJson, projectId });

const source = { catalog: 'public' as const, catalogId: 'test-package', version: '2.0.0', digest: 'new-digest' };
const installationStore = (target: Record<string, unknown> = {}, version = '1.0.0') => {
  let row: any = { version, digest: 'old-digest', target };
  return {
    findOneBy: async () => row,
    create: (input: unknown) => input,
    save: async (input: unknown) => {
      row = input;
      return input;
    },
  };
};

const testAgent = (name: string) => ({
  name,
  description: 'Test agent',
  systemPrompt: 'Help users.',
  temperature: 0.7,
  topP: 0.95,
  presencePenalty: null,
  frequencyPenalty: 0,
  modelRef: null,
  toolRefs: [],
  skillRefs: [],
});
const packageBase = { manifestVersion: '1.0', semver: '1.0.0', exportedAt: '2026-08-29T00:00:00.000Z', skills: [], commands: [] };
const GENERAL_ASSISTANT_PACKAGE = {
  ...packageBase,
  type: 'agent',
  entrypoint: { kind: 'agent', name: 'General Assistant' },
  agent: testAgent('General Assistant'),
  agents: [],
};
const CONTENT_PIPELINE_PACKAGE = {
  ...packageBase,
  type: 'agency',
  entrypoint: { kind: 'agency', name: 'Content Pipeline' },
  agency: {
    name: 'Content Pipeline',
    outputFormat: 'md',
    entryStepRef: 'Research Topic',
    steps: ['Research Topic', 'Deliver Content'].map((name, index, steps) => ({
      name,
      agentRef: 'General Assistant',
      nextStepRefs: index < steps.length - 1 ? [steps[index + 1]] : [],
    })),
  },
  agents: [testAgent('General Assistant')],
};
const taskStepNames = ['Gather Context', 'Plan Implementation', 'Implement Plan', 'Review Delivery'];
const TASK_DEVELOPMENT_PACKAGE = {
  ...packageBase,
  type: 'agency',
  entrypoint: { kind: 'agency', name: 'Task Development' },
  agency: {
    name: 'Task Development',
    outputFormat: 'md',
    entryStepRef: 'Gather Context',
    steps: taskStepNames.map((name, order) => ({
      name,
      agentRef: 'Task Development Agent',
      nextStepRefs: order < taskStepNames.length - 1 ? [taskStepNames[order + 1]] : undefined,
      returnToStepRef: name === 'Review Delivery' ? 'Plan Implementation' : null,
      stepKind: name === 'Review Delivery' ? 'quality_gate' : undefined,
    })),
  },
  agents: [testAgent('Task Development Agent')],
};

const terminalService = {
  ensureTerminalSteps: async () => ({ finalStep: { id: 'final-step' }, failStep: { id: 'fail-step' } }),
  classifyTerminalStep: (step: { name: string; stepKind?: string }) =>
    step.stepKind === 'final' || step.name === 'Finalizado' ? 'final' : step.stepKind === 'fail' || step.name === 'Falha' ? 'fail' : null,
};

describe('ImportMarketplacePackageUseCase', () => {
  it('reconciles an existing agency graph in place for upgrades and downgrades', async () => {
    const updatedSteps: Array<Record<string, unknown>> = [];
    const deleted: string[] = [];
    const existingAgency = { id: 'agency-existing', name: 'Content Pipeline', projectId, steps: [] };
    const existingSteps = [
      { id: 'research-existing', name: 'Research Topic', agencyId: existingAgency.id, stepKind: 'normal' },
      { id: 'obsolete-step', name: 'Obsolete', agencyId: existingAgency.id, stepKind: 'normal' },
    ];
    const repository = {
      findByAgency: async () => existingSteps,
      runInTransaction: async (work: (repo: unknown) => Promise<unknown>) => work(repository),
      delete: async (id: string) => deleted.push(id),
    } as never;
    const useCase = new ImportMarketplacePackageUseCase(
      { info: () => {} } as never,
      { execute: async () => [{ id: 'agent-existing', name: 'General Assistant', scopeProjectId: projectId }] } as never,
      { execute: async () => [] } as never,
      { execute: async () => ({ id: 'unexpected' }) } as never,
      { execute: async () => ({ id: 'unexpected-agency' }) } as never,
      { execute: async (input) => ({ ...input, id: `new-${input.name}` }) } as never,
      {
        execute: async (input: Record<string, unknown>) => {
          updatedSteps.push(input);
          return { ...existingSteps.find((step) => step.id === input.id), ...input };
        },
      } as never,
      terminalService as never,
      undefined,
      {
        findByProjectId: async () => [existingAgency],
        update: async () => existingAgency,
      } as never,
      projectRepository,
      { execute: async () => ({ id: 'agent-existing' }) } as never,
      repository,
      installationStore({ agencyId: existingAgency.id, agentsByName: { 'General Assistant': 'agent-existing' } }) as never,
    );

    const result = await useCase.execute({ ...importInput(CONTENT_PIPELINE_PACKAGE), source });

    expect(result.agencyId).toBe('agency-existing');
    expect(updatedSteps).toContainEqual(expect.objectContaining({ id: 'research-existing', name: 'Research Topic' }));
    expect(deleted).toEqual(['obsolete-step']);
    expect(updatedSteps).toContainEqual(expect.objectContaining({ id: 'new-Deliver Content', allowedNextStepIds: [], parentId: null }));
  });

  it('updates an existing project agent in place when a marketplace version changes', async () => {
    let updated: Record<string, unknown> | undefined;
    const existing = { id: 'agent-existing', name: 'General Assistant', description: 'Old', scopeProjectId: projectId };
    const useCase = new ImportMarketplacePackageUseCase(
      { info: () => {} } as never,
      { execute: async () => [existing] } as never,
      { execute: async () => [generativeModel] } as never,
      { execute: async () => ({ id: 'unexpected' }) } as never,
      { execute: async () => ({ id: 'agency-1' }) } as never,
      { execute: async () => ({ id: 'step-1' }) } as never,
      { execute: async () => ({}) } as never,
      terminalService as never,
      undefined,
      agencyRepository,
      projectRepository,
      {
        execute: async (_id: string, input: Record<string, unknown>) => {
          updated = input;
          return existing;
        },
      } as never,
      undefined,
      installationStore({ agentId: existing.id, agentsByName: { 'General Assistant': existing.id } }) as never,
    );

    const result = await useCase.execute({
      ...importInput({
        ...GENERAL_ASSISTANT_PACKAGE,
        semver: '2.0.0',
        agent: {
          ...GENERAL_ASSISTANT_PACKAGE.agent,
          description: 'Updated',
          systemPrompt: 'New prompt',
          ioProfile: CONTEXT_COMPRESSOR_IO_PROFILE_V1,
          modelPolicy: {
            requirements: {
              supportsTools: false,
              outputContract: { id: 'context-compression', version: 1 },
            },
          },
        },
      }),
      source,
    });

    expect(result.agentId).toBe('agent-existing');
    expect(updated).toMatchObject({
      description: 'Updated',
      systemPrompt: 'New prompt',
      ioProfile: CONTEXT_COMPRESSOR_IO_PROFILE_V1,
      modelId: generativeModel.id,
    });
  });

  it('imports a marketplace agent package with ioProfile and modelPolicy', async () => {
    const createdAgents: Array<{ id: string; name: string }> = [];
    let createdInput: Record<string, unknown> | undefined;
    const useCase = new ImportMarketplacePackageUseCase(
      { info: () => {} } as never,
      { execute: async () => createdAgents } as never,
      { execute: async () => [generativeModel] } as never,
      {
        execute: async (input) => {
          createdInput = input;
          const agent = { id: `agent-${createdAgents.length + 1}`, name: input.name as string };
          createdAgents.push(agent);
          return agent;
        },
      } as never,
      { execute: async () => ({ id: 'agency-1' }) } as never,
      { execute: async (input) => ({ id: `step-${input.name}` }) } as never,
      { execute: async () => ({}) } as never,
      terminalService as never,
      undefined,
      agencyRepository,
      projectRepository,
    );

    const result = await useCase.execute(
      importInput({
        ...GENERAL_ASSISTANT_PACKAGE,
        agent: {
          ...GENERAL_ASSISTANT_PACKAGE.agent,
          ioProfile: CONTEXT_COMPRESSOR_IO_PROFILE_V1,
          modelPolicy: {
            requirements: {
              supportsTools: false,
              outputContract: { id: 'context-compression', version: 1 },
            },
          },
        },
      }),
    );

    expect(result.success).toBe(true);
    expect(result.type).toBe('agent');
    expect(result.agentId).toBe('agent-1');
    expect(createdAgents).toHaveLength(1);
    expect(createdAgents[0]?.name).toBe('General Assistant');
    expect(createdInput?.ioProfile).toEqual(CONTEXT_COMPRESSOR_IO_PROFILE_V1);
    expect(createdInput?.modelId).toBe(generativeModel.id);
  });

  it('ignores legacy decisionGraph and decisionEngine fields on import (retrocompat)', async () => {
    const createdAgents: Array<{ id: string; name: string }> = [];
    let createdInput: Record<string, unknown> | undefined;
    const useCase = new ImportMarketplacePackageUseCase(
      { info: () => {} } as never,
      { execute: async () => createdAgents } as never,
      { execute: async () => [generativeModel] } as never,
      {
        execute: async (input) => {
          createdInput = input;
          const agent = { id: `agent-${createdAgents.length + 1}`, name: input.name as string };
          createdAgents.push(agent);
          return agent;
        },
      } as never,
      { execute: async () => ({ id: 'agency-1' }) } as never,
      { execute: async (input) => ({ id: `step-${input.name}` }) } as never,
      { execute: async () => ({}) } as never,
      terminalService as never,
      undefined,
      agencyRepository,
      projectRepository,
    );

    const legacyGraph: LegacyDecisionGraph = {
      version: 1,
      revision: 2,
      entryNodeId: 'ask',
      maxSteps: 12,
      maxProviderCalls: 48,
      defaultResponses: [],
      nodes: [
        { id: 'ask', kind: 'choice', prompt: 'Proceed?', enabled: true, order: 0, options: [{ id: 'yes', description: 'Yes' }], sources: [] },
        { id: 'run', kind: 'tool', toolId: 'search', argumentSource: 'fixed' },
        { id: 'end', kind: 'terminal', result: 'completed' },
      ],
    };

    const result = await useCase.execute(
      importInput({
        ...GENERAL_ASSISTANT_PACKAGE,
        agent: {
          ...GENERAL_ASSISTANT_PACKAGE.agent,
          decisionGraph: legacyGraph as never,
          decisionEngine: { name: 'Legacy engine', description: 'Removed in Phase D', revision: 7 },
        },
      }),
    );

    expect(result.success).toBe(true);
    expect(createdInput?.decisionGraph).toBeUndefined();
    expect(createdInput?.decisionEngine).toBeUndefined();
  });

  it.each([
    {
      label: 'unknown ioProfile property',
      agent: { ...GENERAL_ASSISTANT_PACKAGE.agent, ioProfile: { ...CONTEXT_COMPRESSOR_IO_PROFILE_V1, extra: 'unsupported' } },
    },
    {
      label: 'tool.result response source without toolRef',
      agent: {
        ...GENERAL_ASSISTANT_PACKAGE.agent,
        ioProfile: {
          version: 1,
          response: { source: { kind: 'tool.result' }, data: { op: 'path', path: '/summary' } },
        },
      },
    },
    {
      label: 'literal secret inside ioProfile',
      agent: {
        ...GENERAL_ASSISTANT_PACKAGE.agent,
        ioProfile: {
          version: 1,
          response: {
            source: { kind: 'assistant.content' },
            data: { op: 'literal', value: 'Bearer secret-token-value-1234567890' },
          },
        },
      },
    },
    {
      label: 'mismatched modelPolicy outputContract vs ioProfile outputContract',
      agent: {
        ...GENERAL_ASSISTANT_PACKAGE.agent,
        ioProfile: CONTEXT_COMPRESSOR_IO_PROFILE_V1,
        modelPolicy: {
          requirements: {
            supportsTools: false,
            outputContract: { id: 'context-compression', version: 2 },
          },
        },
      },
    },
  ])('rejects $label before writing', async ({ agent }) => {
    let writes = 0;
    const useCase = new ImportMarketplacePackageUseCase(
      { info: () => {} } as never,
      { execute: async () => [] } as never,
      { execute: async () => [] } as never,
      {
        execute: async () => {
          writes++;
          return { id: 'unexpected' };
        },
      } as never,
      { execute: async () => ({ id: 'agency-1' }) } as never,
      { execute: async () => ({ id: 'step-1' }) } as never,
      { execute: async () => ({}) } as never,
      terminalService as never,
      undefined,
      agencyRepository,
      projectRepository,
    );
    await expect(
      useCase.execute(
        importInput({
          ...GENERAL_ASSISTANT_PACKAGE,
          agent,
        }),
      ),
    ).rejects.toThrow();
    expect(writes).toBe(0);
  });

  it('resolves marketplace toolRefs into agent permissions', async () => {
    let createdInput: Record<string, unknown> | undefined;
    const migrationPackage = {
      ...GENERAL_ASSISTANT_PACKAGE,
      agent: { ...testAgent('Migration Assistant'), toolRefs: ['discover_agent_migration_sources', 'create_skill'] },
      entrypoint: { kind: 'agent', name: 'Migration Assistant' },
    };
    const useCase = new ImportMarketplacePackageUseCase(
      { info: () => {} } as never,
      { execute: async () => [] } as never,
      { execute: async () => [] } as never,
      {
        execute: async (input) => {
          createdInput = input as Record<string, unknown>;
          return { id: 'migration-agent', name: 'Migration Assistant' };
        },
      } as never,
      { execute: async () => ({ id: 'agency-1' }) } as never,
      { execute: async () => ({ id: 'step-1' }) } as never,
      { execute: async () => ({}) } as never,
      terminalService as never,
      {
        findOne: async ({ where }: { where: { name: string } }) => ({ id: `tool-${where.name}`, name: where.name }),
      } as never,
      agencyRepository,
      projectRepository,
    );

    await useCase.execute(importInput(migrationPackage));

    expect(createdInput?.toolCallPermissions).toEqual([
      { kind: 'tool', toolId: 'tool-discover_agent_migration_sources' },
      { kind: 'tool', toolId: 'tool-create_skill' },
    ]);
  });

  it('imports a marketplace agency package with steps', async () => {
    const createdAgents: Array<{ id: string; name: string }> = [];
    const createdSteps: Array<{ id: string; name: string; agencyId: string }> = [];
    const useCase = new ImportMarketplacePackageUseCase(
      { info: () => {} } as never,
      { execute: async () => createdAgents } as never,
      { execute: async () => [] } as never,
      {
        execute: async (input) => {
          const agent = { id: `agent-${createdAgents.length + 1}`, name: input.name as string };
          createdAgents.push(agent);
          return agent;
        },
      } as never,
      {
        execute: async (input) => ({
          id: 'agency-1',
          name: input.name,
        }),
      } as never,
      {
        execute: async (input) => {
          const step = { id: `step-${createdSteps.length + 1}`, name: input.name, agencyId: input.agencyId as string };
          createdSteps.push(step);
          return step;
        },
      } as never,
      { execute: async () => ({}) } as never,
      terminalService as never,
      undefined,
      agencyRepository,
      projectRepository,
    );

    const result = await useCase.execute(importInput(CONTENT_PIPELINE_PACKAGE));

    expect(result.success).toBe(true);
    expect(result.type).toBe('agency');
    expect(result.agencyId).toBe('agency-1');
    expect(createdAgents).toHaveLength(1);
    expect(createdSteps).toHaveLength(2);
  });

  it('preserves the Task Development review gate and its route back to planning', async () => {
    const createdSteps: Array<{ id: string; name: string; stepKind?: string }> = [];
    const updates: Array<{ id: string; allowedNextStepIds?: string[] }> = [];
    const useCase = new ImportMarketplacePackageUseCase(
      { info: () => {} } as never,
      { execute: async () => [] } as never,
      { execute: async () => [] } as never,
      { execute: async () => ({ id: 'task-development-agent', name: 'Task Development Agent' }) } as never,
      { execute: async () => ({ id: 'task-development-agency' }) } as never,
      {
        execute: async (input) => {
          const step = { id: `step-${createdSteps.length + 1}`, name: input.name as string, stepKind: input.stepKind as string | undefined };
          createdSteps.push(step);
          return step;
        },
      } as never,
      {
        execute: async (input) => {
          updates.push(input);
          return {};
        },
      } as never,
      terminalService as never,
      undefined,
      agencyRepository,
      projectRepository,
    );

    const result = await useCase.execute(importInput(TASK_DEVELOPMENT_PACKAGE));

    expect(result.success).toBe(true);
    expect(createdSteps.map((step) => step.name)).toEqual(['Gather Context', 'Plan Implementation', 'Implement Plan', 'Review Delivery']);
    expect(createdSteps.at(-1)?.stepKind).toBe('quality_gate');
    expect(updates).toEqual([
      { id: 'step-1', allowedNextStepIds: ['step-2'] },
      { id: 'step-2', allowedNextStepIds: ['step-3'] },
      { id: 'step-3', allowedNextStepIds: ['step-4'] },
      { id: 'step-4', allowedNextStepIds: ['step-2'] },
    ]);
  });

  it.each([
    { name: 'legacy order', agency: { name: 'Invalid', steps: [{ name: 'Work', order: 0 }] } },
    { name: 'missing name', agency: { steps: [] } },
    { name: 'missing entry', agency: { name: 'Invalid', entryStepRef: 'Missing', steps: [] } },
    { name: 'missing edge', agency: { name: 'Invalid', steps: [{ name: 'Work', nextStepRefs: ['Missing'] }] } },
  ])('rejects $name before creating or changing agents', async ({ agency }) => {
    for (const existing of [false, true]) {
      const writes: string[] = [];
      const useCase = new ImportMarketplacePackageUseCase(
        { info: () => {} } as never,
        { execute: async () => (existing ? [{ id: 'existing-agent', name: 'Must not persist', scopeProjectId: projectId }] : []) } as never,
        { execute: async () => [] } as never,
        {
          execute: async () => {
            writes.push('create');
            return { id: 'partial-agent' };
          },
        } as never,
        {} as never,
        {} as never,
        {} as never,
        terminalService as never,
        undefined,
        agencyRepository,
        projectRepository,
        {
          execute: async () => {
            writes.push('update');
          },
        } as never,
      );
      await expect(
        useCase.execute(
          importInput({
            type: 'agency',
            agents: [testAgent('Must not persist')],
            agency,
          }),
        ),
      ).rejects.toThrow();
      expect(writes).toEqual([]);
    }
  });

  it('rejects legacy marketplace packages containing order', async () => {
    const createdSteps: any[] = [];
    const updates: any[] = [];
    const useCase = new ImportMarketplacePackageUseCase(
      { info: () => {} } as never,
      { execute: async () => [] } as never,
      { execute: async () => [] } as never,
      {} as never,
      { execute: async () => ({ id: 'agency' }) } as never,
      {
        execute: async (input: any) => {
          const created = { ...input, id: 'work-id' };
          createdSteps.push(created);
          return created;
        },
      } as never,
      { execute: async (input: any) => updates.push(input) } as never,
      terminalService as never,
      undefined,
      agencyRepository,
      projectRepository,
    );

    await expect(
      useCase.execute(
        importInput({
          type: 'agency',
          agency: {
            name: 'Legacy',
            steps: [
              { name: 'Finalizado', stepKind: 'final', order: 9_999 },
              { name: 'Work', stepKind: 'normal', order: 10_000, nextStepRefs: ['Finalizado'] },
            ],
          },
        }),
      ),
    ).rejects.toThrow(/order.*não é mais aceito/i);
    expect(createdSteps).toHaveLength(0);
    expect(updates).toHaveLength(0);
  });
});

describe('Marketplace package identity', () => {
  function fixture() {
    const agents: any[] = [{ id: 'local-agent', name: 'General Assistant', scopeProjectId: projectId, systemPrompt: 'KEEP LOCAL' }];
    const writes: string[] = [];
    const store = installationStore();
    store.findOneBy = async () => null;
    let persisted: any = null;
    store.findOneBy = async () => persisted;
    store.save = async (input: any) => {
      persisted = input;
      return input;
    };
    const useCase = new ImportMarketplacePackageUseCase(
      { info: () => {} } as never,
      { execute: async () => agents } as never,
      { execute: async () => [] } as never,
      {
        execute: async (input: any) => {
          const agent = { ...input, id: `imported-${agents.length}` };
          agents.push(agent);
          writes.push('create');
          return agent;
        },
      } as never,
      {} as never,
      {} as never,
      {} as never,
      terminalService as never,
      undefined,
      agencyRepository,
      projectRepository,
      {
        execute: async (id: string, input: any) => {
          writes.push(id);
          Object.assign(
            agents.find((agent) => agent.id === id),
            input,
          );
        },
      } as never,
      undefined,
      store as never,
    );
    return { useCase, agents, writes };
  }
  it('keeps unrelated same-name agents intact and repeats the same version without writes', async () => {
    const { useCase, agents, writes } = fixture();
    const input = { ...importInput(GENERAL_ASSISTANT_PACKAGE), source };
    const first = await useCase.execute(input);
    const second = await useCase.execute(input);
    expect(first.agentId).toBe(second.agentId);
    expect(first.agentId).not.toBe('local-agent');
    expect(agents[0].systemPrompt).toBe('KEEP LOCAL');
    expect(agents[1].name).not.toBe(agents[0].name);
    expect(writes).toEqual(['create']);
  });
  it('rejects altered content of the same immutable version before writes', async () => {
    const { useCase, writes } = fixture();
    await useCase.execute({ ...importInput(GENERAL_ASSISTANT_PACKAGE), source });
    await expect(
      useCase.execute({ ...importInput({ ...GENERAL_ASSISTANT_PACKAGE, agent: { ...GENERAL_ASSISTANT_PACKAGE.agent, systemPrompt: 'changed' } }), source }),
    ).rejects.toThrow('new version');
    expect(writes).toEqual(['create']);
  });
  it('serializes concurrent installation requests to prevent duplicate resources', async () => {
    const { useCase, writes } = fixture();
    const input = { ...importInput(GENERAL_ASSISTANT_PACKAGE), source };
    const [one, two] = await Promise.all([useCase.execute(input), useCase.execute(input)]);
    expect(one.agentId).toBe(two.agentId);
    expect(writes).toEqual(['create']);
  });
  it('updates only the installed identity on a new version and recreates a deleted target safely', async () => {
    const { useCase, writes, agents } = fixture();
    const first = await useCase.execute({ ...importInput(GENERAL_ASSISTANT_PACKAGE), source });
    await useCase.execute({
      ...importInput({ ...GENERAL_ASSISTANT_PACKAGE, agent: { ...GENERAL_ASSISTANT_PACKAGE.agent, systemPrompt: 'v3' } }),
      source: { ...source, version: '3.0.0', digest: 'v3' },
    });
    expect(writes).toEqual(['create', first.agentId!]);
    expect(agents[0].systemPrompt).toBe('KEEP LOCAL');
    agents.splice(1, 1);
    await useCase.execute({ ...importInput(GENERAL_ASSISTANT_PACKAGE), source: { ...source, version: '4.0.0', digest: 'v4' } });
    expect(writes).toEqual(['create', first.agentId!, 'create']);
  });
});

it('does not overwrite an unrelated agency with the same catalog display name', async () => {
  const local = { id: 'local-agency', name: 'Content Pipeline', projectId, description: 'KEEP LOCAL' };
  let createdName = '';
  let updated = false;
  const useCase = new ImportMarketplacePackageUseCase(
    { info: () => {} } as never,
    { execute: async () => [] } as never,
    { execute: async () => [] } as never,
    { execute: async () => ({ id: 'import-agent' }) } as never,
    {
      execute: async (input: any) => {
        createdName = input.name;
        return { ...input, id: 'new-agency' };
      },
    } as never,
    { execute: async (input: any) => ({ ...input, id: input.name }) } as never,
    { execute: async () => ({}) } as never,
    terminalService as never,
    undefined,
    {
      findByProjectId: async () => [local],
      update: async (id: string) => {
        updated = id === local.id;
        return local;
      },
    } as never,
    projectRepository,
  );
  const result = await useCase.execute(importInput(CONTENT_PIPELINE_PACKAGE));
  expect(result.agencyId).toBe('new-agency');
  expect(createdName).not.toBe(local.name);
  expect(updated).toBe(false);
  expect(local.description).toBe('KEEP LOCAL');
});

it.each(['missing second-agent tool', 'missing step agent'])('preflights %s before creating the first resource', async (scenario) => {
  const writes: string[] = [];
  const useCase = new ImportMarketplacePackageUseCase(
    { info: () => {} } as never,
    { execute: async () => [] } as never,
    { execute: async () => [] } as never,
    {
      execute: async () => {
        writes.push('agent');
        return { id: 'partial' };
      },
    } as never,
    {
      execute: async () => {
        writes.push('agency');
        return { id: 'partial-agency' };
      },
    } as never,
    {} as never,
    {} as never,
    terminalService as never,
    { findOne: async () => null } as never,
    agencyRepository,
    projectRepository,
  );
  const packageJson = {
    ...CONTENT_PIPELINE_PACKAGE,
    agents: [testAgent('General Assistant'), { ...testAgent('Second'), toolRefs: scenario === 'missing second-agent tool' ? ['not-installed'] : [] }],
    agency: {
      ...CONTENT_PIPELINE_PACKAGE.agency,
      steps: [{ name: 'Research Topic', agentRef: scenario === 'missing step agent' ? 'Absent' : 'General Assistant' }],
    },
  };
  await expect(useCase.execute(importInput(packageJson))).rejects.toThrow();
  expect(writes).toEqual([]);
});
