import { describe, expect, it } from 'bun:test';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { EMPTY_PROJECT_SNAPSHOT } from '@/server/shared/schemas/project-snapshot.schema';

const projectId = '00000000-0000-4000-8000-000000000001';

describe('ApplyProjectSnapshotUseCase permissions', () => {
  it('copies a mapped system Skill into the project without altering the global package on repeated imports', async () => {
    const original = { id: 'system-skill', name: 'Native guide', description: 'Bundled', installationOrigin: 'system', originProjectId: null };
    const skills = new Map<string, any>([[original.id, { ...original }]]);
    const files = new Map<string, any[]>([[original.id, [{ path: 'SKILL.md', content: 'Bundled content' }]]]);
    const mappings = new Map([['skill:native', original.id]]);
    let sequence = 0;
    const project: any = { id: projectId, name: 'Current project', remoteVersion: 1 };
    const skillRepository = {
      find: async ({ where }: any) => [...skills.values()].filter((value) => value.originProjectId === where.originProjectId),
      findOne: async ({ where }: any) =>
        [...skills.values()].find((value) => Object.entries(where).every(([key, expected]) => value[key] === expected)) ?? null,
      create: (value: any) => ({ ...value, id: value.id ?? `project-skill-${++sequence}` }),
      save: async (value: any) => {
        skills.set(value.id, { ...value });
        return value;
      },
    };
    const useCase: any = Object.assign(Object.create(ApplyProjectSnapshotUseCase.prototype), {
      logger: { warn: () => undefined, info: () => undefined },
      projects: {
        findById: async () => project,
        findAll: async () => [project],
        update: async (_id: string, value: any) => Object.assign(project, value),
      },
      skills: skillRepository,
      skillFiles: {
        create: (value: any) => value,
        delete: async ({ skill }: any) => {
          files.delete(skill.id);
        },
        save: async (values: any[]) => {
          for (const value of values) files.set(value.skill.id, [...(files.get(value.skill.id) ?? []), value]);
        },
      },
      refs: {
        resolveMappedLocalId: async (_project: string, ref: string) => mappings.get(ref) ?? null,
        registerMapping: async (value: any) => {
          mappings.set(value.harnessRef, value.localId);
        },
      },
    });
    const snapshot = structuredClone(EMPTY_PROJECT_SNAPSHOT);
    snapshot.meta.name = project.name;
    snapshot.harness.skills.push({
      ref: 'skill:native',
      name: original.name,
      description: original.description,
      files: [{ path: 'SKILL.md', content: 'Project content' }],
    });
    const prepared = await useCase.prepareSkillImports(projectId, project, snapshot);
    expect(prepared.changes[0].previousName).toBeUndefined();
    await useCase.execute(projectId, snapshot);
    const importedId = mappings.get('skill:native')!;
    expect(importedId).not.toBe(original.id);
    expect(skills.get(importedId)).toMatchObject({ originProjectId: projectId, installationOrigin: 'local' });
    snapshot.harness.skills[0].files[0].content = 'Updated project content';
    await useCase.execute(projectId, snapshot);
    expect(mappings.get('skill:native')).toBe(importedId);
    expect(skills.size).toBe(2);
    expect(skills.get(original.id)).toEqual(original);
    expect(files.get(original.id)).toEqual([{ path: 'SKILL.md', content: 'Bundled content' }]);
    expect(files.get(importedId)?.[0].content).toBe('Updated project content');
  });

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
      resolvePortableLabRefs: async (id: string, labRefs: string[]) => {
        expect(id).toBe(projectId);
        expect(labRefs).toEqual([portableLabRef]);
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
    refs.resolveMappedLocalId = async (projectKey, ref) => (ref === 'task:private' ? 'private-task' : priorResolve(projectKey, ref));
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
    refs.resolveMappedLocalId = async (projectKey, ref) => (ref === 'trace:private' ? 'private-trace' : priorResolve(projectKey, ref));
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

describe('ApplyProjectSnapshotUseCase strict reference prevalidation', () => {
  const validate = (snapshot: unknown) =>
    (Object.create(ApplyProjectSnapshotUseCase.prototype) as { assertAllReferences(value: unknown): void }).assertAllReferences(snapshot);

  it('shares an editable aggregator draft while rejecting multiple aggregate routes', () => {
    const snapshot = structuredClone(EMPTY_PROJECT_SNAPSHOT);
    snapshot.harness.agencies.push({
      ref: 'agency:draft',
      name: 'Draft',
      description: '',
      entryStepRef: 'step:parent',
      steps: [
        { ref: 'step:parent', name: 'Parent', stepKind: 'normal', allowedNextStepRefs: [], maxRetries: 3 },
        { ref: 'step:child', name: 'Child', stepKind: 'normal', parentRef: 'step:parent', allowedNextStepRefs: [], maxRetries: 3 },
        { ref: 'step:final', name: 'Final', stepKind: 'final', allowedNextStepRefs: [], maxRetries: 0 },
      ],
    });
    expect(() => validate(snapshot)).not.toThrow();
    snapshot.harness.agencies[0]!.steps[0]!.allowedNextStepRefs = ['step:final', 'step:child'];
    expect(() => validate(snapshot)).toThrow('cannot have multiple routes');
  });

  it('rejects missing meta membership refs before writes', () => {
    expect(() => validate({ ...EMPTY_PROJECT_SNAPSHOT, meta: { ...EMPTY_PROJECT_SNAPSHOT.meta, linkedAgentRefs: ['agent:missing'] } })).toThrow(
      'Snapshot linked agent ref is missing',
    );
    expect(() => validate({ ...EMPTY_PROJECT_SNAPSHOT, meta: { ...EMPTY_PROJECT_SNAPSHOT.meta, linkedAgencyRefs: ['agency:missing'] } })).toThrow(
      'Snapshot linked agency ref is missing',
    );
  });

  it('requires resolvable advisor bindings before importing any permissions', () => {
    const agent = { ref: 'agent:primary', toolPermissionRefs: [], mcpRefs: [], skillRefs: [], advisorBindings: [{ agentRef: 'agent:helper' }] };
    const snapshot = { ...EMPTY_PROJECT_SNAPSHOT, harness: { ...EMPTY_PROJECT_SNAPSHOT.harness, agents: [agent] } };
    expect(() => validate(snapshot)).toThrow('Snapshot advisor reference');
    snapshot.harness.agents.push({ ...agent, ref: 'agent:helper', advisorBindings: [] });
    expect(() => validate(snapshot)).not.toThrow();
    agent.advisorBindings[0].agentRef = 'agent:primary';
    expect(() => validate(snapshot)).toThrow('self-referencing');
  });

  it('rejects missing eval proposal targets before writes', () => {
    expect(() =>
      validate({
        ...EMPTY_PROJECT_SNAPSHOT,
        evalProposals: [{ ref: 'tool:proposal', targetType: 'agent', targetRef: 'agent:missing' }],
      }),
    ).toThrow('Snapshot eval proposal target ref is missing');
  });

  it('rejects direct and indirect sub-agency cycles before writes', () => {
    const agency = (ref: string, subAgencyRef: string) => ({
      ref,
      name: ref,
      description: null,
      steps: [
        {
          ref: `step:${ref}`,
          name: `Step ${ref}`,
          description: null,
          order: 0,
          stepKind: 'normal',
          maxRetries: 3,
          agentRef: null,
          subAgencyRef,
          parentRef: null,
          allowedNextStepRefs: [],
        },
      ],
    });

    expect(() =>
      validate({
        ...EMPTY_PROJECT_SNAPSHOT,
        harness: { ...EMPTY_PROJECT_SNAPSHOT.harness, agencies: [agency('agency:a', 'agency:a')] },
      }),
    ).toThrow(/contain a cycle/i);

    expect(() =>
      validate({
        ...EMPTY_PROJECT_SNAPSHOT,
        harness: {
          ...EMPTY_PROJECT_SNAPSHOT.harness,
          agencies: [agency('agency:a', 'agency:b'), agency('agency:b', 'agency:c'), agency('agency:c', 'agency:a')],
        },
      }),
    ).toThrow(/contain a cycle/i);
  });
});
