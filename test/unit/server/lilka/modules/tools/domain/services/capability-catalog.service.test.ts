import { describe, expect, it } from 'bun:test';
import type { Repository } from 'typeorm';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ToolRegistryContract } from '@/server/lilka/tools/domain/contracts/tool-registry.contract';
import type { ToolRepository } from '@/server/lilka/tools/domain/repositories/tool.repository';
import { CapabilityCatalogService } from '@/server/lilka/tools/domain/services/capability-catalog.service';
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
} as const;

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
    toolUseMode: AgentCapabilityMode.DIRECT,
    skillUseMode: AgentCapabilityMode.DIRECT,
    mcpUseMode: AgentCapabilityMode.DIRECT,
    toolExecutionMode: ToolExecutionMode.SYNC,
    scopeProjectId: null,
    toolCallPermissions: [{ kind: ToolCallPermissionKind.TOOL, toolId: TOOL_ID, tool }],
    ...overrides,
  } as unknown as AgentEntity;
  const agents = { findOne: async () => agent } as unknown as Repository<AgentEntity>;
  const subagentTools = Object.entries(SUBAGENT_TOOL_IDS).map(([name, id]) => ({ ...tool, id, name }));
  const tools = { findAll: async () => [tool, ...subagentTools] } as unknown as ToolRepository;
  const definitions = [
    { name: 'read_file', description: 'Read a file', group: 'filesystem', parametersSchema: { type: 'object' } },
    { name: 'search_tools', description: 'Discover tools', group: 'discovery', parametersSchema: { type: 'object' }, persist: false },
    { name: 'check_process', description: 'Check process', group: 'ai', parametersSchema: { type: 'object' } },
    { name: 'spawn_subagent', description: 'Spawn', group: 'ai', parametersSchema: { type: 'object' } },
    { name: 'spawn_subagent_team', description: 'Spawn team', group: 'ai', parametersSchema: { type: 'object' } },
    { name: 'submit_result', description: 'Submit', group: 'ai', parametersSchema: { type: 'object' } },
  ];
  const registry = { values: () => definitions } as unknown as ToolRegistryContract;
  return new CapabilityCatalogService(agents, tools, registry);
}

describe('CapabilityCatalogService', () => {
  it('matches direct and async effective runtime tools without making automatic tools selectable', async () => {
    const direct = await makeService().query({ agentId: AGENT_ID });
    expect(direct.find((item) => item.name === 'read_file')).toMatchObject({ selectable: true, selected: true, effective: true });
    expect(direct.find((item) => item.name === 'check_process')).toMatchObject({ selectable: false, automatic: true, effective: false });

    const asyncCatalog = await makeService({ toolExecutionMode: ToolExecutionMode.ASYNC }).query({ agentId: AGENT_ID });
    expect(asyncCatalog.find((item) => item.name === 'check_process')).toMatchObject({ selectable: false, automatic: true, effective: true });
  });

  it('projects progressive proxies and keeps the operational permission selected but not natively effective', async () => {
    const catalog = await makeService({ toolUseMode: AgentCapabilityMode.DISCOVERY }).query({ agentId: AGENT_ID });
    expect(catalog.find((item) => item.name === 'read_file')).toMatchObject({ selected: true, effective: false });
    expect(catalog.find((item) => item.name === 'search_tools')).toMatchObject({ kind: 'discovery-proxy', automatic: true, effective: true });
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
    const catalog = await makeService().query({ agentId: AGENT_ID, agencyExecutionPreview: 'subagency_terminal' });
    expect(catalog.find((item) => item.name === 'send_task')).toBeDefined();
    expect(catalog.find((item) => item.name === 'complete_subagency')).toBeUndefined();
    expect(catalog.find((item) => item.name === 'post_task_comment')).toBeDefined();
    expect(catalog.find((item) => item.name === 'list_past_steps')).toBeDefined();
  });

  it('redacts sensitive schema keys from the public DTO projection', async () => {
    const service = makeService();
    const registry = (service as unknown as { registry: { values: () => unknown[] } }).registry;
    registry.values = () => [
      { name: 'read_file', description: 'Read a file', group: 'filesystem', parametersSchema: { type: 'object', headers: { authorization: 'secret' } } },
    ];
    const item = (await service.query({ agentId: AGENT_ID })).find((candidate) => candidate.name === 'read_file');
    expect(item.parametersSchema).toEqual({ type: 'object' });
  });

  it('uses the same permission, mode, depth and role rules as the runtime for subagent capabilities', async () => {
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

    const root = await service.query({ agentId: AGENT_ID, currentDepth: 0, maxDepth: 3, subagentRole: 'team-leader' });
    expect(root.find((item) => item.name === 'spawn_subagent')?.effective).toBe(false);
    expect(root.find((item) => item.name === 'spawn_subagent_team')?.effective).toBe(true);
    expect(root.find((item) => item.name === 'submit_result')?.effective).toBe(true);

    const leader = await service.query({ agentId: AGENT_ID, currentDepth: 1, maxDepth: 3, subagentRole: 'team-leader' });
    expect(leader.find((item) => item.name === 'spawn_subagent')?.effective).toBe(true);
    expect(leader.find((item) => item.name === 'spawn_subagent_team')?.effective).toBe(false);

    const worker = await service.query({ agentId: AGENT_ID, currentDepth: 1, maxDepth: 3, subagentRole: 'worker' });
    expect(worker.find((item) => item.name === 'spawn_subagent')?.effective).toBe(false);
    const depthLimit = await service.query({ agentId: AGENT_ID, currentDepth: 2, maxDepth: 3, subagentRole: 'team-leader' });
    expect(depthLimit.find((item) => item.name === 'spawn_subagent')?.effective).toBe(false);

    const discovery = await makeService({ toolUseMode: AgentCapabilityMode.DISCOVERY, toolCallPermissions: permissions as never }).query({
      agentId: AGENT_ID,
      currentDepth: 0,
      maxDepth: 3,
      subagentRole: 'team-leader',
    });
    expect(discovery.find((item) => item.name === 'spawn_subagent_team')).toMatchObject({ selected: true, effective: false });
    expect(discovery.find((item) => item.name === 'search_tools')?.effective).toBe(true);
  });

  it('labels persisted MCP inventory as unprobed cache and never as connected or effective', async () => {
    const mcp = {
      id: '00000000-0000-4000-8000-000000000003',
      name: 'stale-server',
      tools: [{ name: 'remote_tool', description: 'Cached', group: 'mcp', parametersSchema: { type: 'object' } }],
    };
    const catalog = await makeService({ toolCallPermissions: [{ kind: ToolCallPermissionKind.MCP, mcpId: mcp.id, mcp }] as never }).query({
      agentId: AGENT_ID,
    });
    expect(catalog.find((item) => item.name === 'remote_tool')).toMatchObject({
      dynamicState: 'cached',
      effective: false,
      reasonCode: 'MCP_METADATA_CACHED_NOT_PROBED',
    });
  });
});
