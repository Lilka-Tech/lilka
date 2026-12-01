import { describe, expect, it } from 'bun:test';
import { BuildProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/build-project-snapshot.use-case';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { AdvisorPolicySchema } from '@/server/shared/types/advisor-policy';

const logger = { info: () => undefined, debug: () => undefined } as any;
const projectId = '00000000-0000-4000-8000-000000000001';
const agentId = '00000000-0000-4000-8000-000000000002';
const permittedMcpId = '00000000-0000-4000-8000-000000000003';
const projectMcpId = '00000000-0000-4000-8000-000000000004';
const permittedSkillId = '00000000-0000-4000-8000-000000000005';
const projectSkillId = '00000000-0000-4000-8000-000000000006';

function createUseCase() {
  const agent = {
    id: agentId,
    name: 'Projeto agent',
    description: 'Escopo do projeto',
    type: AgentType.INTERNAL,
    toolUseMode: AgentCapabilityMode.DISCOVERY,
    skillUseMode: AgentCapabilityMode.DISCOVERY,
    mcpUseMode: AgentCapabilityMode.DISCOVERY,
    toolCallPermissions: [{ mcpId: permittedMcpId }, { skillId: permittedSkillId }, { toolId: '00000000-0000-4000-8000-000000000099' }],
  };
  const mcp = (id: string, originProjectId: string | null = null) => ({
    id,
    name: `MCP ${id}`,
    originProjectId,
    tools: [],
  });
  const skill = (id: string, originProjectId: string | null = null) => ({
    id,
    name: `Skill ${id}`,
    description: 'safe',
    originProjectId,
    files: [],
  });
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
      findByIds: async (ids: string[]) => (ids.includes(permittedMcpId) ? [mcp(permittedMcpId)] : []),
      findByOriginProjectId: async () => [mcp(projectMcpId, projectId)],
      findAll: async () => {
        throw new Error('global MCP lookup must not be called');
      },
    },
    {
      findByIds: async (ids: string[]) => (ids.includes(permittedSkillId) ? [skill(permittedSkillId)] : []),
      findByOriginProjectId: async () => [skill(projectSkillId, projectId)],
      findAll: async () => {
        throw new Error('global skill lookup must not be called');
      },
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
    { execute: async () => undefined },
    { findByIds: async () => [] },
    { findById: async () => null },
    { portableRequirements: async () => [] },
    { find: async () => [] },
    { find: async () => [] },
    { snapshot: async () => undefined },
    { find: async () => [] },
    { find: async () => [] },
    { findOneBy: async () => null },
    { getPortableLabRefs: async () => [] },
  ) as any;
}

describe('BuildProjectSnapshotUseCase capability closure', () => {
  it('does not export a legacy decision graph on project snapshots', async () => {
    const useCase = createUseCase();
    const agent = (await useCase.agentRepository.findAgentsByIds())[0];
    agent.toolCallPermissions = [];
    const snapshot = await useCase.execute(projectId);
    expect(snapshot.harness.agents[0].decisionGraph).toBeNull();
  });
  it('fails automatic sharing before silently dropping a local custom-tool permission', async () => {
    for (const permission of [
      { kind: 'tool', toolId: 'local-tool', tool: { kind: 'custom' } },
      { kind: 'tool', toolId: 'missing-tool' },
      { kind: 'mcp', mcpId: 'local-mcp' },
    ]) {
      const useCase = createUseCase();
      const agent = (await useCase.agentRepository.findAgentsByIds())[0];
      agent.toolCallPermissions = [permission];
      await expect(useCase.execute(projectId, { automaticSharing: true })).rejects.toThrow('cannot preserve');
    }
  });

  it('preserves scoped advisor closure and policy while bounding cycles and rejecting foreign helpers', async () => {
    const useCase = createUseCase();
    const primary = (await useCase.agentRepository.findAgentsByIds())[0];
    primary.scopeProjectId = projectId;
    const policy = { version: 1, purpose: 'Inspect selected evidence', limits: { maxCalls: 2 } };
    primary.toolCallPermissions = [{ kind: 'advisor', advisorAgentId: 'helper', advisorPolicy: policy }];
    const helper = {
      ...primary,
      id: 'helper',
      name: 'Helper',
      scopeProjectId: projectId,
      toolCallPermissions: [{ kind: 'advisor', advisorAgentId: primary.id }],
    };
    useCase.agentRepository.findAgentById = async () => helper;
    const snapshot = await useCase.execute(projectId, { automaticSharing: true });
    expect(snapshot.harness.agents).toHaveLength(2);
    expect(snapshot.harness.agents[0].advisorBindings).toEqual([{ agentRef: 'agent:helper', policy: AdvisorPolicySchema.parse(policy) }]);
    expect(snapshot.harness.agents[1].advisorBindings).toEqual([{ agentRef: `agent:${agentId}`, policy: null }]);
    helper.scopeProjectId = 'foreign-project';
    await expect(useCase.execute(projectId, { automaticSharing: true })).rejects.toThrow('outside the exported project scope');
  });

  it('rejects a private advisor even when stale project links already include it', async () => {
    for (const scopeProjectId of [null, 'foreign-project']) {
      const useCase = createUseCase();
      const primary = (await useCase.agentRepository.findAgentsByIds())[0];
      primary.scopeProjectId = projectId;
      primary.toolCallPermissions = [{ kind: 'advisor', advisorAgentId: 'private-helper' }];
      const helper = { ...primary, id: 'private-helper', name: 'Private helper', scopeProjectId, toolCallPermissions: [] };
      useCase.agentRepository.findAgentsByIds = async () => [primary, helper];
      await expect(useCase.execute(projectId, { automaticSharing: true })).rejects.toThrow('outside the exported project scope');
    }
  });

  it('preserves built-in bindings and rejects missing Skills in automatic sharing', async () => {
    const useCase = createUseCase();
    const agent = (await useCase.agentRepository.findAgentsByIds())[0];
    agent.toolCallPermissions = [{ kind: 'tool', toolId: 'local-tool', tool: { id: 'local-tool', kind: 'builtin', name: 'calculate' } }];
    const snapshot = await useCase.execute(projectId, { automaticSharing: true });
    expect(snapshot.harness.agents[0].toolPermissionRefs).toEqual(['tool:builtin/calculate']);
    expect(snapshot.harness.builtinToolRequirements).toEqual([{ ref: 'tool:builtin/calculate', name: 'calculate' }]);
    agent.toolCallPermissions = [{ kind: 'skill', skillId: 'missing-skill' }];
    await expect(useCase.execute(projectId, { automaticSharing: true })).rejects.toThrow('cannot resolve Skill dependency');
  });

  it('shares native system Skill packages used by the per-project lilkagent', async () => {
    const useCase = createUseCase();
    const agent = (await useCase.agentRepository.findAgentsByIds())[0];
    agent.name = 'lilkagent';
    agent.scopeProjectId = projectId;
    agent.toolCallPermissions = [{ kind: 'skill', skillId: permittedSkillId }];
    const nativeSkill = {
      id: permittedSkillId,
      name: 'Lilka Memory Expert',
      description: 'Native memory guide',
      installationOrigin: 'system',
      originProjectId: null,
      originCapabilityId: null,
      files: [{ path: 'SKILL.md', content: '# Native memory guide' }],
    };
    useCase.skillRepository.findByIds = async () => [nativeSkill];
    const snapshot = await useCase.execute(projectId, { automaticSharing: true });
    expect(snapshot.harness.agents[0].skillRefs).toEqual([`skill:${permittedSkillId}`]);
    expect(snapshot.harness.skills.find((skill: { ref: string }) => skill.ref === `skill:${permittedSkillId}`)).toMatchObject({
      name: nativeSkill.name,
      files: nativeSkill.files,
    });
    for (const overrides of [
      { installationOrigin: 'local' },
      { installationOrigin: 'downloaded' },
      { originProjectId: 'another-project' },
      { originCapabilityId: 'plugin-component' },
    ]) {
      useCase.skillRepository.findByIds = async () => [{ ...nativeSkill, ...overrides }];
      await expect(useCase.execute(projectId, { automaticSharing: true })).rejects.toThrow('requires a project-owned Skill');
    }
  });

  it('requires an explicit project clone before publishing a private or foreign Skill dependency', async () => {
    for (const originProjectId of [null, '00000000-0000-4000-8000-000000000099']) {
      const useCase = createUseCase();
      const agent = (await useCase.agentRepository.findAgentsByIds())[0];
      agent.toolCallPermissions = [{ kind: 'skill', skillId: permittedSkillId }];
      const privateSkill = {
        id: permittedSkillId,
        name: 'Private instructions',
        description: '',
        originProjectId,
        files: [{ path: 'SKILL.md', content: 'PRIVATE_SKILL_SENTINEL' }],
      };
      useCase.skillRepository.findByIds = async () => [privateSkill];
      await expect(useCase.execute(projectId, { automaticSharing: true })).rejects.toThrow('requires a project-owned Skill');
      privateSkill.originProjectId = projectId;
      const shared = await useCase.execute(projectId, { automaticSharing: true });
      expect(shared.harness.skills.find((skill: { ref: string }) => skill.ref === `skill:${permittedSkillId}`).files[0].content).toBe('PRIVATE_SKILL_SENTINEL');
    }
  });

  it('exports every project cron schedule through the generic trigger projection', async () => {
    const useCase = createUseCase();
    useCase.triggers = {
      find: async () => [
        { id: '00000000-0000-4000-8000-000000000090', type: 'cron', name: 'Self Improvement (daily)', behaviorKey: 'self-improvement', isActive: false },
        { id: '00000000-0000-4000-8000-000000000091', type: 'cron', name: 'User schedule', behaviorKey: null, isActive: false },
      ],
    };
    const snapshot = await useCase.execute(projectId);
    expect(snapshot.triggers.map((trigger: { name: string }) => trigger.name)).toEqual(['Self Improvement (daily)', 'User schedule']);
    expect(JSON.stringify(snapshot.triggers)).not.toContain('behaviorKey');
  });

  it('preserves renamed cron schedules regardless of legacy target markers', async () => {
    const useCase = createUseCase();
    const ownedAgent = '00000000-0000-4000-8000-000000000092';
    const ownedAgency = '00000000-0000-4000-8000-000000000093';
    const findAgents = useCase.agentRepository.findAgentsByIds;
    useCase.agentRepository.findAgentsByIds = (ids: string[]) =>
      ids.includes(ownedAgent) ? [{ id: ownedAgent, behaviorKey: 'conversation-title' }] : findAgents(ids);
    useCase.agencyRepository.findAgenciesByIds = async (ids: string[]) => (ids.includes(ownedAgency) ? [{ id: ownedAgency, behaviorKey: 'chronicle' }] : []);
    useCase.triggers = {
      find: async () => [
        { id: '00000000-0000-4000-8000-000000000090', type: 'cron', name: 'Renamed agency schedule', agencyId: ownedAgency, isActive: false },
        { id: '00000000-0000-4000-8000-000000000091', type: 'cron', name: 'Renamed agent schedule', agentId: ownedAgent, isActive: false },
        { id: '00000000-0000-4000-8000-000000000094', type: 'cron', name: 'Conversation Titles (daily)', isActive: false },
      ],
    };
    const snapshot = await useCase.execute(projectId);
    expect(snapshot.triggers.map((trigger: { name: string }) => trigger.name)).toEqual([
      'Renamed agency schedule',
      'Renamed agent schedule',
      'Conversation Titles (daily)',
    ]);
  });

  it('uses stable Knowledge lab refs only for the portable sharing build', async () => {
    const useCase = createUseCase();
    const sourceAgent = (await useCase.agentRepository.findAgentsByIds())[0];
    sourceAgent.knowledgeLabIds = ['local-lab'];
    let calls = 0;
    useCase.knowledgePortable = {
      getPortableLabRefs: async (id: string, labIds: string[]) => {
        calls++;
        expect(id).toBe(projectId);
        expect(labIds).toEqual(['local-lab']);
        return ['00000000-0000-4000-8000-000000000081'];
      },
    };
    expect((await useCase.execute(projectId)).harness.agents[0].knowledgeLabRefs).toBeUndefined();
    expect(calls).toBe(0);
    expect((await useCase.execute(projectId, { includePortableKnowledge: true })).harness.agents[0].knowledgeLabRefs).toEqual([
      '00000000-0000-4000-8000-000000000081',
    ]);
    expect(calls).toBe(1);
  });
  it('omits private and unresolved task traces rather than exporting them without their owner', async () => {
    const useCase = createUseCase();
    useCase.tasks = {
      find: async () => [
        {
          id: 'private',
          status: 'completed',
          triggerExecution: { curation: { principalId: 'owner' } },
        },
      ],
    };
    useCase.traces = {
      find: async () => [
        { id: 'private-trace', taskId: 'private' },
        { id: 'foreign-trace', taskId: 'unresolved-task' },
      ],
    };
    const snapshot = await useCase.execute(projectId);
    expect(snapshot.tasks.items).toEqual([]);
    expect(snapshot.tasks.traces).toEqual([]);
    expect(JSON.stringify(snapshot)).not.toContain('private-trace');
    expect(JSON.stringify(snapshot)).not.toContain('unresolved-task');
  });
  it('excludes private or unresolved task messages while retaining ordinary conversation messages', async () => {
    const useCase = createUseCase();
    useCase.tasks = {
      find: async () => [
        {
          id: 'private',
          status: 'completed',
          triggerExecution: { curation: { principalId: 'owner' } },
        },
        { id: 'ordinary-task', status: 'running' },
      ],
    };
    const now = new Date();
    const conversation = {
      id: 'conversation',
      title: 'Safe title',
      kind: 'agent',
      surface: 'chat',
      updatedAt: now,
      messages: [
        {
          id: 'ordinary',
          role: 'user',
          content: 'ordinary text',
          createdAt: now,
        },
        {
          id: 'ordinary-task-message',
          taskId: 'ordinary-task',
          role: 'assistant',
          content: 'ordinary task text',
          createdAt: now,
        },
        {
          id: 'private-message',
          taskId: 'private',
          role: 'assistant',
          content: 'PRIVATE_EVIDENCE',
          createdAt: now,
        },
        {
          id: 'unknown-message',
          taskId: 'unknown',
          role: 'assistant',
          content: 'UNKNOWN_EVIDENCE',
          createdAt: now,
        },
      ],
    };
    useCase.conversationRepository = {
      findAllByProjectId: async () => [conversation],
      findConversationById: async () => conversation,
    };
    const snapshot = await useCase.execute(projectId);
    expect(snapshot.conversations.items[0].messages).toHaveLength(2);
    expect(snapshot.conversations.items[0].messages[0].content).toBe('ordinary text');
    expect(snapshot.conversations.items[0].messages[1].content).toBe('ordinary task text');
    expect(JSON.stringify(snapshot)).not.toContain('PRIVATE_EVIDENCE');
    expect(JSON.stringify(snapshot)).not.toContain('UNKNOWN_EVIDENCE');
  });
  it('exports embedded authorship on conversation messages and derives task authorship from the first user message', async () => {
    const useCase = createUseCase();
    const now = new Date();
    const authorId = '11111111-1111-4111-8111-111111111111';
    useCase.tasks = {
      find: async () => [
        {
          id: 'ordinary-task',
          type: 'agency',
          status: 'completed',
          userProfileId: 'profile-1',
          createdAt: now,
          updatedAt: now,
        },
      ],
    };
    const conversation = {
      id: 'conversation',
      title: 'Safe title',
      kind: 'agent',
      surface: 'chat',
      updatedAt: now,
      messages: [
        {
          id: 'authored',
          role: 'user',
          content: 'hi',
          actorUserId: authorId,
          authorName: 'Ada Lovelace',
          createdAt: now,
        },
      ],
    };
    useCase.conversationRepository = {
      findAllByProjectId: async () => [conversation],
      findConversationById: async () => conversation,
    };
    useCase.messages = {
      createQueryBuilder: () => ({
        where: () => ({
          andWhere: () => ({
            orderBy: () => ({
              addOrderBy: () => ({
                getMany: async () => [
                  {
                    taskId: 'ordinary-task',
                    role: 'user',
                    actorUserId: authorId,
                    authorName: 'Ada Lovelace',
                    createdAt: now,
                  },
                ],
              }),
            }),
          }),
        }),
      }),
    };
    const snapshot = await useCase.execute(projectId);
    expect(snapshot.conversations.items[0].messages[0]).toMatchObject({
      authorId,
      authorName: 'Ada Lovelace',
    });
    expect(snapshot.tasks.items[0]).toMatchObject({
      authorId,
      authorName: 'Ada Lovelace',
    });
  });

  it('drops an author name that looks like a secret while keeping the author id', async () => {
    const useCase = createUseCase();
    const now = new Date();
    const authorId = '11111111-1111-4111-8111-111111111111';
    useCase.tasks = { find: async () => [] };
    const conversation = {
      id: 'conversation',
      title: 'Safe title',
      kind: 'agent',
      surface: 'chat',
      updatedAt: now,
      messages: [
        {
          id: 'authored',
          role: 'user',
          content: 'hi',
          actorUserId: authorId,
          authorName: 'api_key=leak',
          createdAt: now,
        },
      ],
    };
    useCase.conversationRepository = {
      findAllByProjectId: async () => [conversation],
      findConversationById: async () => conversation,
    };
    const snapshot = await useCase.execute(projectId);
    expect(snapshot.conversations.items[0].messages[0].authorId).toBe(authorId);
    expect(snapshot.conversations.items[0].messages[0].authorName).toBeNull();
    expect(JSON.stringify(snapshot)).not.toContain('api_key=leak');
  });

  it('exports ACP requirements without launch secrets and preserves their portable identity on reexport', async () => {
    const useCase = createUseCase();
    const local = '00000000-0000-4000-8000-000000000081';
    const portable = '00000000-0000-4000-8000-000000000082';
    const agent = (await useCase.agentRepository.findAgentsByIds([agentId]))[0];
    agent.type = AgentType.ACP;
    agent.executionSequence = [{ type: 'acp', id: local }];
    agent.resolvedExecutionSequence = [
      {
        type: 'acp',
        id: local,
        entity: {
          id: local,
          name: 'Local ACP',
          command: '/private/launch',
          args: ['secret-value'],
          envData: { SECRET: 'private-value' },
        },
      },
    ];
    useCase.harnessRefs.getOrCreateHarnessRef = async (_project: string, type: string, id: string) => `${type}:${type === 'acp-provider' ? portable : id}`;
    const snapshot = await useCase.execute(projectId);
    expect(snapshot.harness.acpProviders).toEqual([{ ref: `acp-provider:${portable}`, name: 'Local ACP' }]);
    expect(snapshot.harness.agents[0].executionSequence).toEqual([{ type: 'acp', id: local, ref: `acp-provider:${portable}` }]);
    expect(JSON.stringify(snapshot)).not.toContain('/private/launch');
    expect(JSON.stringify(snapshot)).not.toContain('private-value');
    expect(JSON.stringify(snapshot)).not.toContain('secret-value');
  });

  it('includes every model in the ordered execution queue, including fallback-only models', async () => {
    const useCase = createUseCase();
    const primary = '00000000-0000-4000-8000-000000000071';
    const fallback = '00000000-0000-4000-8000-000000000072';
    const agent = (await useCase.agentRepository.findAgentsByIds([agentId]))[0];
    agent.model = { id: primary };
    agent.executionSequence = [
      { type: 'model', id: primary },
      { type: 'model', id: fallback },
    ];
    const provider = {
      id: 'provider-local',
      name: 'Local fixture',
      baseUrl: 'https://example.com',
    };
    let requested: string[] = [];
    useCase.modelsRepository = {
      findByIds: async (ids: string[]) => {
        requested = ids;
        return ids.map((id) => ({
          id,
          name: id,
          provider,
          supportsTools: true,
          supportsStreaming: true,
        }));
      },
    };
    useCase.providersRepository = { findById: async () => provider };
    const snapshot = await useCase.execute(projectId);
    expect(requested).toEqual([primary, fallback]);
    expect(snapshot.harness.models.map((model: any) => model.ref)).toEqual([`model:${primary}`, `model:${fallback}`]);
  });

  it('exports fallback ACP requirements in queue order and refuses a missing backend', async () => {
    const useCase = createUseCase();
    const primary = '00000000-0000-4000-8000-000000000083';
    const fallback = '00000000-0000-4000-8000-000000000084';
    const agent = (await useCase.agentRepository.findAgentsByIds([agentId]))[0];
    agent.type = AgentType.ACP;
    agent.executionSequence = [primary, fallback].map((id) => ({
      type: 'acp',
      id,
    }));
    agent.resolvedExecutionSequence = [primary, fallback].map((id) => ({
      type: 'acp',
      id,
      entity: { id, name: id },
    }));
    const snapshot = await useCase.execute(projectId);
    expect(snapshot.harness.acpProviders.map((item: any) => item.ref)).toEqual([`acp-provider:${primary}`, `acp-provider:${fallback}`]);
    expect(snapshot.harness.agents[0].executionSequence.map((item: any) => item.ref)).toEqual([`acp-provider:${primary}`, `acp-provider:${fallback}`]);
    agent.resolvedExecutionSequence.pop();
    await expect(useCase.execute(projectId)).rejects.toThrow();
  });

  it('preserves model and provider mappings when reexporting an imported backend', async () => {
    const useCase = createUseCase();
    const local = '00000000-0000-4000-8000-000000000091';
    const provider = {
      id: '00000000-0000-4000-8000-000000000092',
      name: 'Configured locally',
      baseUrl: 'https://example.com',
    };
    const agent = (await useCase.agentRepository.findAgentsByIds([agentId]))[0];
    agent.model = { id: local };
    agent.executionSequence = [{ type: 'model', id: local }];
    useCase.modelsRepository = {
      findByIds: async () => [{ id: local, name: 'Model', provider }],
    };
    useCase.providersRepository = { findById: async () => provider };
    useCase.harnessRefs.getOrCreateHarnessRef = async (_project: string, type: string, id: string) =>
      type === 'model' ? 'model:portable-alias' : type === 'provider' ? 'provider:portable-alias' : `${type}:${id}`;
    const snapshot = await useCase.execute(projectId);
    expect(snapshot.harness.providers[0].ref).toBe('provider:portable-alias');
    expect(snapshot.harness.models[0].ref).toBe('model:portable-alias');
    expect(snapshot.harness.models[0].providerRef).toBe('provider:portable-alias');
    expect(snapshot.harness.agents[0].modelRef).toBe('model:portable-alias');
    expect(snapshot.harness.agents[0].executionSequence[0].ref).toBe('model:portable-alias');
  });

  it('exports only agent-permitted or project-origin MCPs and skills, never global resources', async () => {
    const snapshot = await createUseCase().execute(projectId);

    expect(snapshot.harness.mcps.map((item) => item.ref).sort()).toEqual([`mcp:${permittedMcpId}`, `mcp:${projectMcpId}`].sort());
    expect(snapshot.harness.skills.map((item) => item.ref).sort()).toEqual([`skill:${permittedSkillId}`, `skill:${projectSkillId}`].sort());
    expect(snapshot.harness.agents[0]?.mcpRefs).toEqual([`mcp:${permittedMcpId}`]);
    expect(snapshot.harness.agents[0]?.skillRefs).toEqual([`skill:${permittedSkillId}`]);
    expect(snapshot.harness.agents[0]?.toolPermissionRefs).toEqual([]);
  });

  function hookTarget(targetId: string) {
    const actionId = '00000000-0000-4000-8000-0000000000a1';
    return {
      id: 'hook-project',
      ownerType: 'project',
      ownerId: projectId,
      event: 'session_start',
      resolution: 'compose',
      enabled: true,
      order: 0,
      condition: null,
      migrationSource: null,
      actions: [
        {
          id: actionId,
          kind: 'agent',
          enabled: true,
          order: 0,
          condition: null,
          config: {
            id: actionId,
            kind: 'agent',
            enabled: true,
            order: 0,
            condition: null,
            agent: { type: 'agent', id: targetId },
            inputTemplate: 'Review the run',
            timeoutMs: 1000,
          },
          failurePolicy: { kind: 'continue' },
        },
      ],
    };
  }

  it('exports a Project Hook Agent target through a portable agent ref and closure', async () => {
    const useCase = createUseCase();
    const targetId = '00000000-0000-4000-8000-0000000000a2';
    useCase.projectHooks = { find: async () => [hookTarget(targetId)] };
    useCase.agentRepository.findAgentById = async () => ({
      id: targetId,
      name: 'Hook target',
      type: AgentType.INTERNAL,
      scopeProjectId: projectId,
      toolCallPermissions: [],
    });
    const snapshot = await useCase.execute(projectId);
    expect(snapshot.harness.hooks?.[0].actions[0].reference).toEqual({ type: 'agent', ref: `agent:${targetId}` });
    expect(snapshot.harness.agents.map((item: { ref: string }) => item.ref)).toContain(`agent:${targetId}`);
    expect(snapshot.harness.acpProviders ?? []).toEqual([]);
  });

  it('carries the Hook target Agent ACP Engine as a portable provider requirement', async () => {
    const useCase = createUseCase();
    const targetId = '00000000-0000-4000-8000-0000000000a3';
    const providerId = '00000000-0000-4000-8000-0000000000c1';
    useCase.projectHooks = { find: async () => [hookTarget(targetId)] };
    useCase.agentRepository.findAgentById = async () => ({
      id: targetId,
      name: 'ACP Hook target',
      type: AgentType.INTERNAL,
      scopeProjectId: projectId,
      toolCallPermissions: [],
      executionSequence: [{ type: 'acp', id: providerId }],
    });
    useCase.cognitiveAcpProviders = { findOneBy: async ({ id }: { id: string }) => (id === providerId ? { id: providerId, name: 'Cursor CLI' } : null) };
    const snapshot = await useCase.execute(projectId);
    expect(snapshot.harness.hooks?.[0].actions[0].reference).toEqual({ type: 'agent', ref: `agent:${targetId}` });
    expect((snapshot.harness.acpProviders ?? []).map((item: { ref: string }) => item.ref)).toContain(`acp-provider:${providerId}`);
  });

  it('rejects a Project Hook Agent target outside the exported Project', async () => {
    const useCase = createUseCase();
    const targetId = '00000000-0000-4000-8000-0000000000f1';
    useCase.projectHooks = { find: async () => [hookTarget(targetId)] };
    useCase.agentRepository.findAgentById = async () => ({ id: targetId, scopeProjectId: 'foreign-project' });
    await expect(useCase.execute(projectId)).rejects.toThrow('Hook Agent target is missing or outside the exported project scope');
  });
});

it('exports custom model closure with explicit credential slots and ACP requirements without secrets', async () => {
  const useCase = createUseCase();
  const agent = (await useCase.agentRepository.findAgentsByIds())[0];
  agent.toolCallPermissions = [];
  const customId = '00000000-0000-4000-8000-000000000010';
  const concreteId = '00000000-0000-4000-8000-000000000011';
  const acpId = '00000000-0000-4000-8000-000000000012';
  const credentialId = '00000000-0000-4000-8000-000000000013';
  const providers = [
    { id: 'custom-provider', name: 'custom-models', baseUrl: '', apiKey: 'never-export-default' },
    {
      id: 'api-provider',
      name: 'openai',
      baseUrl: 'https://never-export-user:never-export-password@synthetic.invalid/v1?region=us&api_key=never-export-query&sig=never-export-sig&filter=a%20b',
      apiKey: 'never-export-primary',
      credentials: [{ id: credentialId, name: 'Work', apiKey: 'never-export-extra' }],
    },
  ];
  const catalog = [
    {
      id: customId,
      name: 'Custom route',
      provider: providers[0],
      executionSequence: [
        { type: 'model', id: concreteId, credentialId },
        { type: 'acp', id: acpId },
      ],
    },
    { id: concreteId, name: 'Concrete', provider: providers[1], interactionKind: 'generative' },
  ];
  agent.executionSequence = [{ type: 'model', id: customId }];
  useCase.modelsRepository = { findByIds: async (ids: string[]) => catalog.filter((model) => ids.includes(model.id)) };
  useCase.providersRepository = { findById: async (id: string) => providers.find((provider) => provider.id === id) };
  useCase.cognitiveAcpProviders = {
    findOneBy: async ({ id }: { id: string }) =>
      id === acpId ? { id, name: 'Work ACP', registryId: 'codex-acp', command: 'secret-command', envData: { TOKEN: 'never-export-acp' } } : null,
  };
  const snapshot = await useCase.execute(projectId);
  expect(snapshot.harness.models).toHaveLength(2);
  expect(snapshot.harness.models[0].executionSequence).toEqual([
    { type: 'model', id: concreteId, credentialId, ref: `model:${concreteId}` },
    { type: 'acp', id: acpId, ref: `acp-provider:${acpId}` },
  ]);
  expect(snapshot.harness.providers.find((provider: any) => provider.name === 'openai').credentials).toEqual([{ id: credentialId, name: 'Work' }]);
  expect(snapshot.harness.acpProviders).toEqual([{ ref: `acp-provider:${acpId}`, name: 'Work ACP', registryId: 'codex-acp' }]);
  expect(JSON.stringify(snapshot)).not.toContain('never-export');
  expect(JSON.stringify(snapshot)).not.toContain('secret-command');
  expect(snapshot.harness.providers.find((provider: any) => provider.name === 'openai').baseUrl).toBe(
    'https://synthetic.invalid/v1?region=us&api_key=&sig=&filter=a%20b',
  );
  const automatic = await useCase.execute(projectId, { automaticSharing: true });
  expect(automatic.harness.models).toHaveLength(2);
  const originalCredentialId = '00000000-0000-4000-8000-000000000099';
  useCase.harnessRefs.findMappedHarnessRef = async (_project: string, type: string, id: string) =>
    type === 'provider-credential' && id === credentialId ? `provider-credential:${encodeURIComponent(`provider:original:${originalCredentialId}`)}` : null;
  const reexported = await useCase.execute(projectId);
  expect(reexported.harness.providers.find((provider: any) => provider.name === 'openai').credentials).toEqual([{ id: originalCredentialId, name: 'Work' }]);
  expect(reexported.harness.models[0].executionSequence[0].credentialId).toBe(originalCredentialId);
});

it('exports router closure including System 1 judge and remaps explicit credential metadata without secrets', async () => {
  const useCase = createUseCase();
  const agent = (await useCase.agentRepository.findAgentsByIds())[0];
  agent.toolCallPermissions = [];
  const routerId = '00000000-0000-4000-8000-000000000070';
  const candidateId = '00000000-0000-4000-8000-000000000071';
  const decisionId = '00000000-0000-4000-8000-000000000072';
  const credentialId = '00000000-0000-4000-8000-000000000073';
  const providers = [
    { id: 'custom-provider', name: 'custom-models', baseUrl: '' },
    {
      id: 'api-provider',
      name: 'openai',
      baseUrl: 'https://fixture.invalid',
      apiKey: 'private-secret',
      credentials: [{ id: credentialId, name: 'Selected', apiKey: 'named-secret' }],
    },
  ];
  const config = {
    version: 1,
    candidates: [{ type: 'model', id: candidateId, credentialId }],
    decisionModel: { type: 'model', id: decisionId },
    synthesisModel: { type: 'model', id: candidateId, credentialId },
    mode: 'auto',
    timeoutMs: 1000,
    decisionTimeoutMs: 1000,
    maxOutputTokens: 1000,
    criteria: 'Correção',
  };
  const catalog = [
    { id: routerId, name: 'Router', provider: providers[0], routerConfig: config },
    { id: candidateId, name: 'Candidate', provider: providers[1], interactionKind: 'generative' },
    { id: decisionId, name: 'Judge', provider: providers[1], interactionKind: 'choice' },
  ];
  agent.executionSequence = [{ type: 'model', id: routerId }];
  useCase.modelsRepository = { findByIds: async (ids: string[]) => catalog.filter((model) => ids.includes(model.id)) };
  useCase.providersRepository = { findById: async (id: string) => providers.find((provider) => provider.id === id) };
  const snapshot = await useCase.execute(projectId);
  expect(snapshot.harness.models).toHaveLength(3);
  const router = snapshot.harness.models.find((model: any) => model.name === 'Router').routerConfig;
  expect(router.candidates).toEqual([{ ...config.candidates[0], ref: `model:${candidateId}` }]);
  expect(router.decisionModel.ref).toBe(`model:${decisionId}`);
  expect(router.synthesisModel.ref).toBe(`model:${candidateId}`);
  expect(JSON.stringify(snapshot)).not.toContain('private-secret');
  expect(JSON.stringify(snapshot)).not.toContain('named-secret');
});
