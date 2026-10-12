import { describe, expect, it } from 'bun:test';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { EMPTY_PROJECT_SNAPSHOT } from '@/server/shared/schemas/project-snapshot.schema';

const projectId = '00000000-0000-4000-8000-000000000001';

describe('ApplyProjectSnapshotUseCase permissions', () => {
  it('reapplies an agent snapshot through its stable mapping without duplicating it', async () => {
    let creates = 0;
    let mappedId: string | null = null;
    const agents = new Map<string, any>();
    const project: any = { id: projectId, remoteVersion: 1 };
    const entityRepo = {
      create: (value: any) => value,
      save: async (value: any) => value,
      find: async () => [],
      findOne: async () => null,
    };
    const agentRepository = {
      createAgent: async (data: any) => {
        const agent = { ...data, id: `agent-${++creates}` };
        agents.set(agent.id, agent);
        return agent;
      },
      findAgentById: async (id: string) => {
        const agent = agents.get(id);
        if (!agent) throw new Error('not found');
        return agent;
      },
      updateAgent: async (id: string, data: any) => {
        const agent = { ...agents.get(id), ...data, id };
        agents.set(id, agent);
        return agent;
      },
    };
    const projects = {
      findById: async () => project,
      findAll: async () => [project],
      update: async (_id: string, data: any) => Object.assign(project, data),
    };
    const refs = {
      resolveMappedLocalId: async (_project: string, ref: string) => (ref === 'agent:stable' ? mappedId : null),
      registerMapping: async (input: any) => {
        if (input.entityType === 'agent') mappedId = input.localId;
      },
    };
    const useCase = new ApplyProjectSnapshotUseCase(
      { info: () => undefined, debug: () => undefined } as any,
      projects as any,
      agentRepository as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      refs as any,
      entityRepo as any,
      entityRepo as any,
      entityRepo as any,
      entityRepo as any,
      entityRepo as any,
      entityRepo as any,
      entityRepo as any,
      entityRepo as any,
      entityRepo as any,
    ) as any;
    const portableLabRef = '00000000-0000-4000-8000-000000000081';
    const localLabId = '00000000-0000-4000-8000-000000000082';
    const privateLabId = '00000000-0000-4000-8000-000000000083';
    useCase.knowledgePortable = {
      resolvePortableLabRefs: async (id: string, refs: string[]) => {
        expect(id).toBe(projectId);
        expect(refs).toEqual([portableLabRef]);
        return [localLabId];
      },
    };
    const bindings: string[][] = [];
    useCase.knowledgeBindings = {
      replace: async (agent: any, ids: string[]) => {
        bindings.push(ids);
        agent.knowledgeLabBindings = [
          { labId: localLabId, lab: { projectId, isDefault: false } },
          { labId: privateLabId, lab: { projectId, isDefault: true } },
        ];
      },
    };
    const sourceModel = '00000000-0000-4000-8000-000000000099';
    useCase.providers = { create: async () => ({ id: 'local-provider' }) };
    useCase.models = { create: async () => ({ id: 'local-model' }) };
    const snapshot = {
      ...EMPTY_PROJECT_SNAPSHOT,
      meta: {
        ...EMPTY_PROJECT_SNAPSHOT.meta,
        name: 'Stable',
        linkedAgentRefs: ['agent:stable'],
      },
      harness: {
        ...EMPTY_PROJECT_SNAPSHOT.harness,
        providers: [
          {
            ref: 'provider:portable',
            name: 'Portable',
            baseUrl: 'https://example.com',
          },
        ],
        models: [
          {
            ref: `model:${sourceModel}`,
            providerRef: 'provider:portable',
            name: 'Portable model',
          },
        ],
        agents: [
          {
            ref: 'agent:stable',
            knowledgeLabRefs: [portableLabRef],
            injectKnowledgeContext: true,
            name: 'Stable agent',
            description: 'desc',
            type: AgentType.INTERNAL,
            toolUseMode: AgentCapabilityMode.DISCOVERY,
            skillUseMode: AgentCapabilityMode.DISCOVERY,
            mcpUseMode: AgentCapabilityMode.DISCOVERY,
            executionSequence: [{ type: 'model', id: '00000000-0000-4000-8000-000000000099' }],
            mcpRefs: [],
            skillRefs: [],
            toolPermissionRefs: [],
          },
        ],
      },
    };

    await useCase.execute(projectId, snapshot as any);
    await useCase.execute(projectId, snapshot as any);

    expect(creates).toBe(1);
    expect(bindings).toEqual([[localLabId], [localLabId, privateLabId]]);
    expect(agents.get('agent-1')?.injectKnowledgeContext).toBe(true);
    expect(mappedId).toBe('agent-1');
    expect(agents.get('agent-1')?.scopeProjectId).toBe(projectId);
    expect(agents.get('agent-1')?.executionSequence).toEqual([{ type: 'model', id: 'local-model' }]);
    const priorResolve = refs.resolveMappedLocalId;
    refs.resolveMappedLocalId = async (project, ref) => (ref === 'task:private' ? 'private-task' : priorResolve(project, ref));
    let privateWrites = 0;
    useCase.tasks = {
      ...entityRepo,
      findOne: async () => ({
        id: 'private-task',
        projectId,
        triggerExecution: { curation: { principalId: 'owner' } },
      }),
      save: async () => {
        privateWrites++;
      },
    };
    await expect(
      useCase.execute(projectId, {
        ...snapshot,
        tasks: {
          ...snapshot.tasks,
          items: [
            {
              ref: 'task:private',
              type: 'agency',
              status: 'completed',
              input: 'replacement',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ],
        },
      } as any),
    ).rejects.toThrow('Private curation tasks');
    expect(privateWrites).toBe(0);
    refs.resolveMappedLocalId = async (project, ref) => (ref === 'trace:private' ? 'private-trace' : priorResolve(project, ref));
    let traceWrites = 0;
    useCase.traces = {
      ...entityRepo,
      findOne: async () => ({
        id: 'private-trace',
        projectId,
        taskId: 'private-task',
      }),
      save: async () => {
        traceWrites++;
      },
    };
    await expect(
      useCase.execute(projectId, {
        ...snapshot,
        tasks: {
          ...snapshot.tasks,
          traces: [
            {
              ref: 'trace:private',
              status: 'completed',
              createdAt: new Date().toISOString(),
            },
          ],
        },
      } as any),
    ).rejects.toThrow('Private curation traces');
    expect(traceWrites).toBe(0);
    snapshot.harness.models = [];
    const before = JSON.stringify([...agents]);
    await expect(useCase.execute(projectId, snapshot as any)).rejects.toThrow('execution model ref is missing');
    expect(JSON.stringify([...agents])).toBe(before);
  });

  it('rejects non-portable internal tool refs before importing portable permissions', async () => {
    const agentUpdates: Array<{ id: string; data: unknown }> = [];
    let createdAgent = 0;
    let createdMcp = 0;
    let createdSkill = 0;
    const project = { id: projectId, remoteVersion: 1 };
    const entityRepo = {
      create: (value: any) => value,
      save: async (value: any) => value,
    };
    const useCase = new ApplyProjectSnapshotUseCase(
      { info: () => undefined, debug: () => undefined } as any,
      {
        findById: async () => project,
        findAll: async () => [project],
        update: async () => undefined,
      },
      {
        createAgent: async () => ({ id: `agent-${++createdAgent}` }),
        updateAgent: async (id: string, data: unknown) => {
          agentUpdates.push({ id, data });
          return { id };
        },
      },
      { create: async () => ({ id: 'agency-1' }) },
      { create: async () => ({ id: 'step-1' }), update: async () => undefined },
      { createConversation: async () => ({ id: 'conversation-1' }) },
      { createCommand: async (value: any) => ({ ...value, id: 'command-1' }) },
      {
        create: async () => ({ id: `mcp-${++createdMcp}` }),
        update: async () => undefined,
      },
      {
        registerMapping: async () => undefined,
        resolveMappedLocalId: async () => null,
      },
      entityRepo,
      {
        create: (value: any) => ({ ...value, id: `skill-${++createdSkill}` }),
        save: async (value: any) => value,
      },
      entityRepo,
      entityRepo,
      entityRepo,
      entityRepo,
      entityRepo,
      entityRepo,
      entityRepo,
    ) as any;
    const snapshot = {
      ...EMPTY_PROJECT_SNAPSHOT,
      meta: {
        ...EMPTY_PROJECT_SNAPSHOT.meta,
        name: 'Imported',
        visibility: ProjectVisibility.SHARED,
      },
      harness: {
        agents: [
          {
            ref: 'agent:source',
            name: 'Imported agent',
            description: 'desc',
            type: AgentType.INTERNAL,
            toolUseMode: AgentCapabilityMode.DISCOVERY,
            skillUseMode: AgentCapabilityMode.DISCOVERY,
            mcpUseMode: AgentCapabilityMode.DISCOVERY,
            mcpRefs: ['mcp:source'],
            skillRefs: ['skill:source'],
            toolPermissionRefs: ['tool:must-not-import'],
          },
        ],
        agencies: [],
        mcps: [{ ref: 'mcp:source', name: 'Portable MCP', tools: [] }],
        skills: [
          {
            ref: 'skill:source',
            name: 'Portable skill',
            description: 'desc',
            files: [],
          },
        ],
      },
    };

    await expect(useCase.execute(projectId, snapshot)).rejects.toThrow('Snapshot internal tool permission ref is not portable');
    expect(agentUpdates).toHaveLength(0);
  });
});
