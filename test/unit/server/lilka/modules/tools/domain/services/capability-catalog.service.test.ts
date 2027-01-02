import { describe, expect, it } from 'bun:test';
import type { Repository } from 'typeorm';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CapabilityCatalogService } from '@/server/lilka/tools/application/services/capability-catalog.service';
import type { ToolRegistryContract } from '@/server/lilka/tools/domain/contracts/tool-registry.contract';
import type { ToolRepository } from '@/server/lilka/tools/domain/repositories/tool.repository';
import { CapabilityCatalogResponseSchema } from '@/server/lilka/tools/inbound/dtos/capability-catalog.dto';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';

const AGENT_ID = '00000000-0000-4000-8000-000000000001';
const TOOL_ID = '00000000-0000-4000-8000-000000000002';
const SUBAGENT_TOOL_IDS = {
  spawn_subagent: '00000000-0000-4000-8000-000000000010',
  spawn_subagent_team: '00000000-0000-4000-8000-000000000011',
  submit_result: '00000000-0000-4000-8000-000000000012',
  message_subagent: '00000000-0000-4000-8000-000000000014',
} as const;
const ASK_ADVISOR_TOOL_ID = '00000000-0000-4000-8000-000000000013';

function makeService(overrides: Partial<AgentEntity> = {}) {
  const tool = {
    id: TOOL_ID,
    name: 'read_file',
    description: 'Read a file',
    source: 'internal',
    groupId: null,
    group: null,
    parametersSchema: { type: 'object' },
  };
  const agent = {
    id: AGENT_ID,
    type: AgentType.INTERNAL,
    toolUseMode: AgentCapabilityMode.DISCOVERY,
    skillUseMode: AgentCapabilityMode.DISCOVERY,
    mcpUseMode: AgentCapabilityMode.DISCOVERY,
    toolExecutionMode: ToolExecutionMode.SYNC,
    scopeProjectId: null,
    toolCallPermissions: [{ kind: ToolCallPermissionKind.TOOL, toolId: TOOL_ID, tool }],
    ...overrides,
  } as unknown as AgentEntity;
  const agents = {
    findOne: async () => agent,
    find: async () => [],
  } as unknown as Repository<AgentEntity>;
  const subagentTools = Object.entries(SUBAGENT_TOOL_IDS).map(([name, id]) => ({
    ...tool,
    id,
    name,
  }));
  const askAdvisorTool = {
    ...tool,
    id: ASK_ADVISOR_TOOL_ID,
    name: 'ask_advisor',
    group: { id: 'ai', name: 'AI' },
  };
  const tools = {
    findAll: async () => [tool, ...subagentTools, askAdvisorTool],
  } as unknown as ToolRepository;
  const definitions = [
    {
      name: 'read_file',
      description: 'Read a file',
      group: 'filesystem',
      parametersSchema: { type: 'object' },
    },
    {
      name: 'list_tools',
      description: 'Browse permitted tool groups or group tools',
      group: 'discovery',
      parametersSchema: { type: 'object' },
      persist: false,
    },
    {
      name: 'search_tools',
      description: 'Discover tools',
      group: 'discovery',
      parametersSchema: { type: 'object' },
      persist: false,
    },
    {
      name: 'execute_tools',
      description: 'Execute discoverable tools or chain them in code mode',
      group: 'discovery',
      parametersSchema: { type: 'object' },
      persist: false,
    },
    {
      name: 'check_process',
      description: 'Check process',
      group: 'ai',
      parametersSchema: { type: 'object' },
    },
    {
      name: 'spawn_subagent',
      description: 'Spawn',
      group: 'ai',
      parametersSchema: { type: 'object' },
    },
    {
      name: 'spawn_subagent_team',
      description: 'Spawn team',
      group: 'ai',
      parametersSchema: { type: 'object' },
    },
    {
      name: 'submit_result',
      description: 'Submit',
      group: 'ai',
      parametersSchema: { type: 'object' },
    },
    {
      name: 'message_subagent',
      description: 'Message a persisted subagent',
      group: 'ai',
      parametersSchema: { type: 'object' },
    },
    {
      name: 'ask_advisor',
      description: 'Consult an advisor',
      group: 'ai',
      parametersSchema: { type: 'object' },
      executeIn: 'subagent',
    },
  ];
  const registry = {
    values: () => definitions,
  } as unknown as ToolRegistryContract;
  return new CapabilityCatalogService(agents, tools, registry);
}

describe('CapabilityCatalogService', () => {
  it('exposes one advisor item per same-project agent (self excluded) under the a2a group', async () => {
    const PROJECT = '00000000-0000-4000-8000-0000000000a0';
    const agent = {
      id: AGENT_ID,
      type: AgentType.INTERNAL,
      toolUseMode: AgentCapabilityMode.DISCOVERY,
      skillUseMode: AgentCapabilityMode.DISCOVERY,
      mcpUseMode: AgentCapabilityMode.DISCOVERY,
      toolExecutionMode: ToolExecutionMode.SYNC,
      scopeProjectId: PROJECT,
      // Already granted an advisor permission targeting "advisor-a".
      toolCallPermissions: [{ kind: ToolCallPermissionKind.ADVISOR, advisorAgentId: 'advisor-a' }],
    } as unknown as AgentEntity;
    const candidates = [
      {
        id: AGENT_ID,
        name: 'Self',
        type: AgentType.INTERNAL,
        scopeProjectId: PROJECT,
      },
      {
        id: 'advisor-a',
        name: 'Architect',
        type: AgentType.INTERNAL,
        scopeProjectId: PROJECT,
      },
      {
        id: 'advisor-b',
        name: 'ACP Only',
        type: AgentType.ACP,
        scopeProjectId: PROJECT,
      },
    ];
    const agents = {
      findOne: async () => agent,
      find: async () => candidates,
    } as unknown as Repository<AgentEntity>;
    const tools = { findAll: async () => [] } as unknown as ToolRepository;
    const registry = { values: () => [] } as unknown as ToolRegistryContract;
    const service = new CapabilityCatalogService(agents, tools, registry);

    const result = await service.query({
      agentId: AGENT_ID,
      projectId: PROJECT,
    });
    const advisorItems = result.filter((item) => item.origin === 'advisor');

    // Self is excluded; two candidates remain.
    expect(advisorItems.map((item) => item.name).sort()).toEqual(['ask_advisor_acp_only', 'ask_advisor_architect']);
    const architect = advisorItems.find((item) => item.name === 'ask_advisor_architect');
    expect(architect).toBeDefined();
    expect(architect!).toMatchObject({
      group: { key: 'a2a', name: 'a2a - agent to agent' },
      permission: { kind: 'advisor', id: 'advisor-a' },
      selected: true,
      effective: true,
    });
    // ACP advisors are consulted agent-to-agent through the ACP runtime: selectable, and effective
    // once granted. Here it is not granted, so it is selectable but not yet effective.
    const acp = advisorItems.find((item) => item.name === 'ask_advisor_acp_only');
    expect(acp).toBeDefined();
    expect(acp!).toMatchObject({
      group: { key: 'a2a', name: 'a2a - agent to agent' },
      selectable: true,
      selected: false,
      effective: false,
      availability: 'conditional',
    });
  });

  it('does not expose advisor items for a global (projectless) agent', async () => {
    const agent = {
      id: AGENT_ID,
      type: AgentType.INTERNAL,
      toolUseMode: AgentCapabilityMode.DISCOVERY,
      skillUseMode: AgentCapabilityMode.DISCOVERY,
      mcpUseMode: AgentCapabilityMode.DISCOVERY,
      toolExecutionMode: ToolExecutionMode.SYNC,
      scopeProjectId: null,
      toolCallPermissions: [],
    } as unknown as AgentEntity;
    const agents = {
      findOne: async () => agent,
      find: async () => {
        throw new Error('find should not be called for a global agent');
      },
    } as unknown as Repository<AgentEntity>;
    const service = new CapabilityCatalogService(
      agents,
      { findAll: async () => [] } as unknown as ToolRepository,
      {
        values: () => [],
      } as unknown as ToolRegistryContract,
    );
    const result = await service.query({ agentId: AGENT_ID });
    expect(result.filter((item) => item.origin === 'advisor')).toEqual([]);
  });

  it('marks selected registry tools as proxy-authorized and keeps async helpers mode-gated', async () => {
    const direct = await makeService().query({ agentId: AGENT_ID });
    expect(direct.find((item) => item.name === 'read_file')).toMatchObject({
      selectable: true,
      selected: true,
      effective: false,
      reasonCode: 'PROXY_AUTHORIZED',
    });
    expect(direct.find((item) => item.name === 'search_tools')).toMatchObject({
      automatic: true,
      effective: true,
    });
    expect(direct.find((item) => item.name === 'check_process')).toMatchObject({
      selectable: false,
      automatic: true,
      effective: false,
    });

    const asyncCatalog = await makeService({
      toolExecutionMode: ToolExecutionMode.ASYNC,
    }).query({ agentId: AGENT_ID });
    expect(asyncCatalog.find((item) => item.name === 'check_process')).toMatchObject({ selectable: false, automatic: true, effective: true });
  });

  it('projects progressive proxies and keeps the operational permission selected but not natively effective', async () => {
    const catalog = await makeService({
      toolUseMode: AgentCapabilityMode.DISCOVERY,
    }).query({ agentId: AGENT_ID });
    expect(catalog.find((item) => item.name === 'read_file')).toMatchObject({
      selected: true,
      effective: false,
    });
    for (const proxyName of ['list_tools', 'search_tools', 'execute_tools']) {
      expect(catalog.find((item) => item.name === proxyName)).toMatchObject({
        kind: 'discovery-proxy',
        automatic: true,
        effective: true,
      });
    }
  });

  it('marks unified discovery effective when only MCP servers are attached', async () => {
    const catalog = await makeService({
      toolCallPermissions: [
        {
          kind: ToolCallPermissionKind.MCP,
          mcpId: '00000000-0000-4000-8000-000000000099',
          mcp: { id: '00000000-0000-4000-8000-000000000099', name: 'brave' },
        },
      ] as never,
    }).query({ agentId: AGENT_ID });

    expect(catalog.find((item) => item.name === 'search_tools')).toMatchObject({
      kind: 'discovery-proxy',
      effective: true,
    });
  });

  it('always exposes agency-only capabilities as conditional and non-selectable outside a task', async () => {
    const catalog = await makeService().query({ agentId: AGENT_ID });
    expect(catalog.find((item) => item.name === 'send_task')).toMatchObject({
      origin: 'agency-runtime',
      selectable: false,
      selected: false,
      effective: false,
      availability: 'conditional',
      reasonCode: 'REQUIRES_AGENCY_ROUTING_STEP',
    });
    expect(catalog.find((item) => item.name === 'finish_task_with_status')).toBeUndefined();
  });

  it('filters agency-runtime capabilities to the tools exposed in a preview execution mode', async () => {
    const catalog = await makeService().query({
      agentId: AGENT_ID,
      agencyExecutionPreview: 'subagency_terminal',
    });
    expect(catalog.find((item) => item.name === 'send_task')).toBeDefined();
    expect(catalog.find((item) => item.name === 'complete_subagency')).toBeUndefined();
    expect(catalog.find((item) => item.name === 'post_task_comment')).toBeDefined();
    expect(catalog.find((item) => item.name === 'list_past_steps')).toBeDefined();
  });

  it('redacts sensitive schema keys from the public DTO projection', async () => {
    const service = makeService();
    const registry = (service as unknown as { registry: { values: () => unknown[] } }).registry;
    registry.values = () => [
      {
        name: 'read_file',
        description: 'Read a file',
        group: 'filesystem',
        parametersSchema: {
          type: 'object',
          headers: { authorization: 'secret' },
        },
      },
    ];
    const item = (await service.query({ agentId: AGENT_ID })).find((candidate) => candidate.name === 'read_file');
    expect(item.parametersSchema).toEqual({ type: 'object' });
  });

  it('uses the same permission, mode, depth and role rules as the runtime for subagent capabilities', async () => {
    const isEffective = (items: Array<{ name: string; effective: boolean }>, name: string) => items.find((item) => item.name === name)?.effective;
    const noPermission = makeService();
    const noPermissionCatalog = await noPermission.query({ agentId: AGENT_ID });
    expect(noPermissionCatalog.find((item) => item.name === 'spawn_subagent')).toMatchObject({ selectable: true, selected: false, effective: false });

    const permissions = Object.entries(SUBAGENT_TOOL_IDS).map(([name, toolId]) => ({
      kind: ToolCallPermissionKind.TOOL,
      toolId,
      tool: { id: toolId, name },
    }));
    const service = makeService({ toolCallPermissions: permissions as never });
    const outsideExecution = await service.query({ agentId: AGENT_ID });
    expect(outsideExecution.find((item) => item.name === 'spawn_subagent')).toMatchObject({ selectable: true, selected: true, effective: false });

    const root = await service.query({
      agentId: AGENT_ID,
      currentDepth: 0,
      maxDepth: 3,
      subagentRole: 'team-leader',
    });
    expect(isEffective(root, 'spawn_subagent')).toBe(false);
    expect(isEffective(root, 'spawn_subagent_team')).toBe(true);
    expect(isEffective(root, 'submit_result')).toBe(false);

    const leader = await service.query({
      agentId: AGENT_ID,
      currentDepth: 1,
      maxDepth: 3,
      subagentRole: 'team-leader',
    });
    expect(isEffective(leader, 'spawn_subagent')).toBe(true);
    expect(isEffective(leader, 'spawn_subagent_team')).toBe(false);
    expect(isEffective(leader, 'submit_result')).toBe(true);

    const worker = await service.query({
      agentId: AGENT_ID,
      currentDepth: 1,
      maxDepth: 3,
      subagentRole: 'worker',
    });
    expect(isEffective(worker, 'spawn_subagent')).toBe(false);
    const depthLimit = await service.query({
      agentId: AGENT_ID,
      currentDepth: 2,
      maxDepth: 3,
      subagentRole: 'team-leader',
    });
    expect(isEffective(depthLimit, 'spawn_subagent')).toBe(false);

    const discovery = await makeService({
      toolUseMode: AgentCapabilityMode.DISCOVERY,
      toolCallPermissions: permissions as never,
    }).query({
      agentId: AGENT_ID,
      currentDepth: 0,
      maxDepth: 3,
      subagentRole: 'team-leader',
    });
    expect(discovery.find((item) => item.name === 'spawn_subagent_team')).toMatchObject({ selected: true, effective: true });
    expect(isEffective(discovery, 'search_tools')).toBe(true);
  });

  it('lists message_subagent under subagent-runtime and makes it effective when selected (not depth-gated)', async () => {
    const unselected = await makeService().query({ agentId: AGENT_ID });
    const unselectedItem = unselected.find((item) => item.name === 'message_subagent');
    expect(unselectedItem).toMatchObject({
      origin: 'subagent-runtime',
      selectable: true,
      selected: false,
      effective: false,
    });

    const permissions = Object.entries(SUBAGENT_TOOL_IDS).map(([name, toolId]) => ({
      kind: ToolCallPermissionKind.TOOL,
      toolId,
      tool: { id: toolId, name },
    }));
    const service = makeService({ toolCallPermissions: permissions as never });

    // Effective at the root (no depth context): a parent conversation can message its subagents.
    const root = await service.query({ agentId: AGENT_ID });
    expect(root.find((item) => item.name === 'message_subagent')).toMatchObject({
      origin: 'subagent-runtime',
      selectable: true,
      selected: true,
      effective: true,
    });

    // Still effective with an explicit depth context (not gated by depth/role like spawn_* tools).
    const withDepth = await service.query({
      agentId: AGENT_ID,
      currentDepth: 0,
      maxDepth: 3,
      subagentRole: 'team-leader',
    });
    expect(withDepth.find((item) => item.name === 'message_subagent')?.effective).toBe(true);
  });

  it('labels persisted MCP inventory as unprobed cache and never as connected or effective', async () => {
    const mcp = {
      id: '00000000-0000-4000-8000-000000000003',
      name: 'stale-server',
      tools: [
        {
          name: 'remote_tool',
          description: 'Cached',
          group: 'mcp',
          parametersSchema: { type: 'object' },
        },
      ],
    };
    const catalog = await makeService({
      toolCallPermissions: [{ kind: ToolCallPermissionKind.MCP, mcpId: mcp.id, mcp }] as never,
    }).query({
      agentId: AGENT_ID,
    });
    expect(catalog.find((item) => item.name === 'remote_tool')).toMatchObject({
      dynamicState: 'cached',
      effective: false,
      reasonCode: 'MCP_METADATA_CACHED_NOT_PROBED',
    });
  });

  it('lists only custom tools owned by the agent project with revision and eligibility state', async () => {
    const service = makeService({
      scopeProjectId: 'project-a',
      toolCallPermissions: [],
    });
    const tools = (service as unknown as { tools: { findAll: () => Promise<unknown[]> } }).tools;
    const base = await tools.findAll();
    tools.findAll = async () => [
      ...base,
      {
        id: 'custom-ready',
        kind: 'custom',
        projectId: 'project-a',
        name: 'duplicated-name',
        displayName: 'Deploy local',
        description: 'Runs the local deployment flow',
        runtimeName: 'deploy_local',
        ref: 'deploy-local-ref',
        packRef: 'deployment-pack',
        executor: { type: 'command', command: 'true' },
        parametersSchema: { type: 'object' },
        version: '1.2.0',
        digest: 'sha256:ready',
        status: 'ready',
        group: null,
      },
      {
        id: 'custom-review',
        kind: 'custom',
        projectId: 'project-a',
        name: 'duplicated-name',
        description: 'Pending review',
        runtimeName: 'pending_review',
        executor: { type: 'command', command: 'true' },
        parametersSchema: { type: 'object' },
        version: '2.0.0',
        digest: 'sha256:review',
        status: 'review-required',
        group: null,
      },
      {
        id: 'foreign-tool',
        kind: 'custom',
        projectId: 'project-b',
        name: 'foreign',
        description: 'Must stay isolated',
        runtimeName: 'foreign',
        executor: { type: 'command', command: 'true' },
        parametersSchema: {},
        status: 'ready',
        group: null,
      },
    ];

    const catalog = CapabilityCatalogResponseSchema.parse(await service.query({ agentId: AGENT_ID, projectId: 'project-a' }));

    expect(catalog.find((item) => item.key === 'project-tool:custom-ready')).toMatchObject({
      name: 'Deploy local',
      runtimeName: 'deploy_local',
      ref: 'deploy-local-ref',
      packRef: 'deployment-pack',
      selectable: true,
      availability: 'conditional',
      permission: { kind: 'tool', id: 'custom-ready' },
      revision: { version: '1.2.0', digest: 'sha256:ready', status: 'ready' },
    });
    expect(catalog.find((item) => item.key === 'project-tool:custom-review')).toMatchObject({
      selectable: false,
      availability: 'unavailable',
      reasonCode: 'PROJECT_TOOL_NOT_READY',
    });
    expect(catalog.some((item) => item.key === 'project-tool:foreign-tool')).toBe(false);
    expect(catalog.filter((item) => item.name === 'duplicated-name')).toHaveLength(1);
  });
});

describe('ACP catalog transport uses hybrid execution', () => {
  it('projects native fs/terminal capabilities and workspace tools via MCP', async () => {
    const names = ['file_read', 'file_write', 'git_status', 'run_shell', 'read_trigger_source'];
    const rows = names.map((name) => ({
      id: name,
      name,
      kind: 'builtin',
      status: 'ready',
    }));
    rows.push({
      id: 'custom-id',
      name: 'custom-runtime',
      kind: 'custom',
      status: 'ready',
      projectId: 'project-a',
      runtimeName: 'custom-runtime',
      ref: 'custom-ref',
      description: 'Custom operation',
      executor: { type: 'script' },
      version: '1.0.0',
      digest: 'digest',
    } as any);
    const service = makeService({
      type: AgentType.ACP,
      scopeProjectId: 'project-a',
      acpOptions: { acpToolStrategy: 'native' },
      toolCallPermissions: rows.map((tool) => ({
        kind: ToolCallPermissionKind.TOOL,
        toolId: tool.id,
        tool,
      })) as any,
    });
    (service as any).tools.findAll = async () => rows;
    (service as any).registry.values = () =>
      names.map((name) => ({
        name,
        group: name.startsWith('git') ? 'git' : 'filesystem',
        description: name,
        parametersSchema: {},
      }));
    const catalog = CapabilityCatalogResponseSchema.parse(await service.query({ agentId: AGENT_ID }));
    for (const name of names) {
      const item = catalog.find((item) => item.name === name)!;
      const native = name === 'file_read' || name === 'file_write' ? 'fs' : name === 'run_shell' ? 'terminal' : 'ignored';
      const transport = native === 'ignored' ? 'mcp' : native;
      expect(item).toMatchObject({
        protocolEffect: transport,
        effective: false,
        reasonCode: 'PROXY_AUTHORIZED',
      });
    }
    expect(catalog.find((item) => item.permission?.id === 'custom-id')).toMatchObject({
      protocolEffect: 'mcp',
      effective: false,
      reasonCode: 'PROXY_AUTHORIZED',
    });
  });
});

describe('custom tool eligibility across all persisted states', () => {
  it('keeps only ready selectable and proxy-authorized, including already-associated tools', async () => {
    const statuses = [
      'ready',
      'review-required',
      'configuration-required',
      'entitlement-required',
      'incompatible',
      'suspended',
      'disabled',
      'update-available',
    ];
    const rows = statuses.map((status) => ({
      id: status,
      name: 'Same name',
      displayName: 'Same name',
      kind: 'custom',
      projectId: 'project-a',
      ref: `ref-${status}`,
      runtimeName: `runtime_${status}`,
      executor: { type: 'script' },
      description: status,
      status,
    }));
    const service = makeService({
      scopeProjectId: 'project-a',
      toolCallPermissions: rows.map((tool) => ({
        kind: ToolCallPermissionKind.TOOL,
        toolId: tool.id,
        tool,
      })) as any,
    });
    (service as any).tools.findAll = async () => rows;
    const catalog = await service.query({ agentId: AGENT_ID });
    for (const status of statuses) {
      expect(catalog.find((item) => item.permission?.id === status)).toMatchObject({
        selected: true,
        selectable: status === 'ready',
        effective: false,
        reasonCode: status === 'ready' ? 'PROXY_AUTHORIZED' : expect.any(String),
        revision: { status },
      });
    }
  });
});

it('explains missing approval instead of trusting a legacy ready flag', async () => {
  const tool = {
    id: 'legacy-ready',
    kind: 'custom',
    projectId: 'project-a',
    name: 'owned_runtime',
    runtimeName: 'owned_runtime',
    ref: 'owned-ref',
    description: 'Owned tool',
    executor: {},
    status: 'ready',
    version: '1.0.0',
    digest: 'owned',
  };
  const service = makeService({
    scopeProjectId: 'project-a',
    toolCallPermissions: [{ kind: ToolCallPermissionKind.TOOL, toolId: tool.id, tool }] as any,
  });
  (service as any).tools.findAll = async () => [tool];
  (service as any).customToolRuntime = {
    readiness: async () => ({
      available: false,
      status: 'review-required',
      reasonCode: 'CUSTOM_TOOL_APPROVAL_REQUIRED',
      reason: 'A revisão atual precisa de aprovação de capacidades.',
    }),
  };
  const catalog = CapabilityCatalogResponseSchema.parse(await service.query({ agentId: AGENT_ID, projectId: 'project-a' }));
  expect(catalog.find((item) => item.permission?.id === tool.id)).toMatchObject({
    selected: true,
    selectable: false,
    effective: false,
    revision: { status: 'review-required' },
    reasonCode: 'CUSTOM_TOOL_APPROVAL_REQUIRED',
  });
});

it('reports ACP automatic discovery proxies and async helpers using their runtime modes', async () => {
  const catalog = await makeService({
    type: AgentType.ACP,
    toolUseMode: AgentCapabilityMode.DISCOVERY,
    toolExecutionMode: ToolExecutionMode.ASYNC,
  }).query({
    agentId: AGENT_ID,
  });
  expect(catalog.find((item) => item.name === 'read_file')).toMatchObject({
    selectable: true,
    selected: true,
    effective: false,
  });
  expect(catalog.find((item) => item.name === 'search_tools')).toMatchObject({
    selectable: false,
    automatic: true,
    effective: true,
    protocolEffect: 'mcp',
  });
  expect(catalog.find((item) => item.name === 'check_process')).toMatchObject({
    selectable: false,
    automatic: true,
    effective: true,
    protocolEffect: 'mcp',
  });
});

it('preserves selected delegation grants but blocks new selection for ACP, while native-first fallback remains usable', async () => {
  const permissions = [{ kind: ToolCallPermissionKind.TOOL, toolId: SUBAGENT_TOOL_IDS.spawn_subagent }];
  const acp = makeService({ type: AgentType.ACP, executionSequence: [{ type: 'acp', id: 'qa-acp' }], toolCallPermissions: permissions as any });
  const catalog = await acp.query({ agentId: AGENT_ID });
  const spawn = catalog.find((item) => item.name === 'spawn_subagent');
  expect(spawn).toMatchObject({
    selected: true,
    selectable: false,
    automatic: false,
    effective: false,
    availability: 'unavailable',
    reasonCode: 'ACP_NATIVE_DELEGATION_UNSUPPORTED',
  });
  const nativeFirst = makeService({
    type: AgentType.INTERNAL,
    executionSequence: [
      { type: 'model', id: 'qa-native' },
      { type: 'acp', id: 'qa-fallback' },
    ],
    toolCallPermissions: permissions as any,
  });
  expect((await nativeFirst.query({ agentId: AGENT_ID })).find((item) => item.name === 'spawn_subagent')?.selectable).toBe(true);
});

it('exposes executable ACP persisted-native delegation schemas only after an explicit native target grant', async () => {
  const target = {
    id: '00000000-0000-4000-8000-000000000099',
    name: 'Granted Native',
    type: AgentType.INTERNAL,
    scopeProjectId: 'project-a',
    executionSequence: [{ type: 'model', id: 'native-engine' }],
  };
  const external = {
    ...target,
    id: '00000000-0000-4000-8000-000000000098',
    name: 'External',
    type: AgentType.ACP,
    executionSequence: [{ type: 'acp', id: 'external' }],
  };
  const service = makeService({
    type: AgentType.ACP,
    scopeProjectId: 'project-a',
    executionSequence: [{ type: 'acp', id: 'parent' }],
    toolCallPermissions: [{ kind: ToolCallPermissionKind.ADVISOR, advisorAgentId: target.id }] as any,
  });
  (service as any).agents.find = async () => [target, external];
  const catalog = CapabilityCatalogResponseSchema.parse(await service.query({ agentId: AGENT_ID, projectId: 'project-a' }));
  const spawn = catalog.find((item) => item.name === 'spawn_subagent')!;
  expect(spawn).toMatchObject({
    automatic: true,
    effective: true,
    availability: 'available',
    protocolEffect: 'mcp',
    reasonCode: 'ACP_PERSISTED_NATIVE_DELEGATION',
  });
  expect((spawn.parametersSchema as any).required).toEqual(['targetAgentId', 'prompt', 'invocationId']);
  expect((spawn.parametersSchema as any).properties.targetAgentId.enum).toEqual([target.id]);
  expect(catalog.find((item) => item.permission?.id === target.id)).toMatchObject({ selectable: true, effective: true, protocolEffect: 'mcp' });
  expect(catalog.find((item) => item.permission?.id === external.id)).toMatchObject({
    selectable: false,
    effective: false,
    reasonCode: 'ACP_NATIVE_TARGET_REQUIRED',
  });
  expect(catalog.find((item) => item.name === 'submit_result')?.effective).toBe(false);
});

it('lists project .agents/tools entries as automatically available without requiring trust approval', async () => {
  const service = makeService({
    scopeProjectId: 'project-a',
    toolCallPermissions: [],
  });
  (service as any).dotAgentsToolFiles = {
    listProjectTools: async (projectId: string) => ({
      packs: [],
      tools: [
        {
          slug: 'deploy_preview',
          packSlug: 'ops',
          scope: 'project',
          projectId,
          scopeRoot: '/tmp/project-a/.agents',
          relativePath: '.agents/tools/ops/deploy_preview.ts',
          absolutePath: '/tmp/project-a/.agents/tools/ops/deploy_preview.ts',
          overridesGlobal: false,
          overriddenByProject: false,
          linkKind: 'local',
          linkedFrom: null,
          definition: {
            name: 'deploy_preview',
            description: 'Deploys a preview environment',
            parameters: { type: 'object', properties: { branch: { type: 'string' } } },
          },
          source: '',
        },
      ],
    }),
  };

  const catalog = CapabilityCatalogResponseSchema.parse(await service.query({ agentId: AGENT_ID, projectId: 'project-a' }));
  expect(catalog.find((item) => item.key === 'project-dotagents-tool:ops:deploy_preview')).toMatchObject({
    name: 'deploy_preview',
    runtimeName: 'deploy_preview',
    packRef: 'ops',
    origin: 'project-tool',
    selectable: false,
    selected: true,
    automatic: true,
    availability: 'conditional',
    reasonCode: 'PROJECT_DOTAGENTS_TOOL_AVAILABLE',
  });
});

it('attaches pipeline task requirements and model readiness (ready, fallback_active_model, unconfigured) to multimodal tools', async () => {
  const agent = {
    id: AGENT_ID,
    type: AgentType.INTERNAL,
    toolUseMode: AgentCapabilityMode.DISCOVERY,
    skillUseMode: AgentCapabilityMode.DISCOVERY,
    mcpUseMode: AgentCapabilityMode.DISCOVERY,
    toolExecutionMode: ToolExecutionMode.SYNC,
    scopeProjectId: null,
    model: {
      id: '00000000-0000-4000-8000-000000000099',
      name: 'gpt-4o',
      interactionKind: 'generative',
      inputModalities: ['text', 'image'],
      outputModalities: ['text'],
      provider: { name: 'openai' },
    },
    toolCallPermissions: [],
  } as unknown as AgentEntity;
  const tools = {
    findAll: async () => [
      { id: '00000000-0000-4000-8000-000000000101', name: 'generate_image', description: 'Gen img', source: 'internal', parametersSchema: { type: 'object' } },
      { id: '00000000-0000-4000-8000-000000000102', name: 'describe_image', description: 'Desc img', source: 'internal', parametersSchema: { type: 'object' } },
      {
        id: '00000000-0000-4000-8000-000000000103',
        name: 'generate_audio',
        description: 'Gen audio',
        source: 'internal',
        parametersSchema: { type: 'object' },
      },
    ],
  } as unknown as ToolRepository;
  const registry = {
    values: () => [
      { name: 'generate_image', description: 'Gen img', group: 'media-image', parametersSchema: { type: 'object' } },
      { name: 'describe_image', description: 'Desc img', group: 'media-image', parametersSchema: { type: 'object' } },
      { name: 'generate_audio', description: 'Gen audio', group: 'media-audio', parametersSchema: { type: 'object' } },
    ],
  } as unknown as ToolRegistryContract;

  const fluxModelId = '00000000-0000-4000-8000-000000000201';
  const dataSource = {
    getRepository: (entity: { name?: string }) => {
      if (entity?.name === 'UserSettingsEntity') {
        return {
          findOne: async () => ({
            defaultCapabilityModels: { imageGeneration: { modelId: fluxModelId, credentialId: null } },
          }),
        };
      }
      return {
        find: async () => [
          {
            id: fluxModelId,
            name: 'FLUX.1-schnell',
            interactionKind: 'media',
            inputModalities: ['text'],
            outputModalities: ['image'],
            provider: { name: 'huggingface' },
          },
        ],
      };
    },
  };

  const agentsWithConnection = { findOne: async () => agent, find: async () => [], manager: { connection: dataSource } } as unknown as Repository<AgentEntity>;
  const service = new CapabilityCatalogService(agentsWithConnection, tools, registry);
  const catalog = CapabilityCatalogResponseSchema.parse(await service.query({ agentId: AGENT_ID }));

  expect(catalog.find((item) => item.name === 'generate_image')?.modelRequirement).toEqual({
    slot: 'imageGeneration',
    pipelineTasks: ['text-to-image'],
    status: 'ready',
    resolvedModelLabel: 'huggingface / FLUX.1-schnell',
  });
  expect(catalog.find((item) => item.name === 'describe_image')?.modelRequirement).toEqual({
    slot: 'imageInput',
    pipelineTasks: ['image-to-text', 'image-text-to-text'],
    status: 'fallback_active_model',
    resolvedModelLabel: 'openai / gpt-4o',
  });
  expect(catalog.find((item) => item.name === 'generate_audio')?.modelRequirement).toEqual({
    slot: 'audioGeneration',
    pipelineTasks: ['text-to-audio'],
    status: 'unconfigured',
  });
});
