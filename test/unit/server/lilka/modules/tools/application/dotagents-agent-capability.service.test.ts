import { describe, expect, it, mock } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DotAgentsAgentCapabilityService } from '@/server/lilka/tools/application/services/dotagents-agent-capability.service';
import { WorkspaceToolDispatcher } from '@/server/lilka/tools/application/services/workspace-tool-dispatcher.service';
import { WorkspaceToolsMappers } from '@/server/lilka/tools/outbound/tools/workspace-mappers';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';

const MODEL_CALLER = '00000000-0000-4000-8000-000000000011' as UUID;
const MODEL_LILKAGENT = '00000000-0000-4000-8000-000000000022' as UUID;
const MODEL_CONFIGURED = '00000000-0000-4000-8000-000000000033' as UUID;
const TOOL_READ_ID = '00000000-0000-4000-8000-000000000101';
const TOOL_SHELL_ID = '00000000-0000-4000-8000-000000000102';
const TOOL_AUTO_ID = '00000000-0000-4000-8000-000000000103';
const TOOL_CUSTOM_OWN_ID = '00000000-0000-4000-8000-000000000104';
const TOOL_CUSTOM_FOREIGN_ID = '00000000-0000-4000-8000-000000000105';
const SKILL_HARNESS_ID = '00000000-0000-4000-8000-000000000201';
const SKILL_REVIEW_ID = '00000000-0000-4000-8000-000000000202';
const MCP_GITHUB_ID = '00000000-0000-4000-8000-000000000301';
const MCP_FOREIGN_ID = '00000000-0000-4000-8000-000000000302';

type FixtureOverrides = {
  agents?: any[];
  agentsById?: Record<string, any>;
  tools?: any[];
  registry?: Record<string, any>;
  models?: any[];
  dotAgentsTools?: any[];
  projectAgentsRoot?: string | null;
  skills?: any[];
  mcps?: any[];
  hookPacks?: any[];
  writeAgentBindings?: (input: any) => Promise<any>;
  readAgentBindings?: (input: any) => Promise<any>;
};

const DEFAULT_REGISTRY: Record<string, any> = {
  file_read: { name: 'file_read', description: 'Read file', dbSource: 'dotagents', parametersSchema: { properties: { path: { description: 'Path' } } } },
  run_shell: { name: 'run_shell', description: 'Run shell command', dbSource: 'dotagents', parametersSchema: { properties: { command: {} } } },
  read_skill: { name: 'read_skill', description: 'Read skill', dbSource: 'dotagents', parametersSchema: {} },
  instruction_only: { name: 'instruction_only', description: 'Internal', dbSource: 'instruction', parametersSchema: {} },
};

const DEFAULT_TOOL_CATALOG = [
  { id: TOOL_READ_ID, name: 'file_read', description: 'Read file', kind: 'builtin', groupId: 'filesystem', status: 'ready' },
  { id: TOOL_SHELL_ID, name: 'run_shell', description: 'Run shell', kind: 'builtin', groupId: 'shell', status: 'ready' },
  { id: TOOL_AUTO_ID, name: 'read_skill', description: 'Auto skill reader', kind: 'builtin', groupId: 'skills', status: 'ready' },
  {
    id: TOOL_CUSTOM_OWN_ID,
    name: 'custom_local',
    runtimeName: 'custom_local',
    description: 'Project custom tool',
    kind: 'custom',
    projectId: 'proj-1',
    executor: { type: 'script' },
    status: 'ready',
  },
  {
    id: TOOL_CUSTOM_FOREIGN_ID,
    name: 'custom_foreign',
    runtimeName: 'custom_foreign',
    description: 'Foreign custom tool',
    kind: 'custom',
    projectId: 'proj-2',
    executor: { type: 'script' },
    status: 'ready',
  },
];

function buildHookMocks(overrides: FixtureOverrides) {
  const writeAgentBindings = mock(overrides.writeAgentBindings ?? (async (input: { hookPack?: string | null }) => ({ hookPack: input.hookPack ?? null })));
  const readAgentBindings = mock(overrides.readAgentBindings ?? (async () => ({ hookPack: 'safety-pack' })));
  const hasHooks = overrides.hookPacks !== undefined || overrides.writeAgentBindings !== undefined || overrides.readAgentBindings !== undefined;
  const hookLoader = hasHooks
    ? ({ listPacks: async () => ({ packs: overrides.hookPacks ?? [{ slug: 'safety-pack' }] }), writeAgentBindings, readAgentBindings } as any)
    : undefined;
  return { hookLoader, writeAgentBindings, readAgentBindings };
}

function buildOptionalServiceDeps(overrides: FixtureOverrides) {
  const hasToolFiles = overrides.dotAgentsTools !== undefined || overrides.projectAgentsRoot !== undefined;
  return {
    modelsRepo: overrides.models ? ({ findAll: async () => overrides.models } as any) : undefined,
    dotAgentsToolFiles: hasToolFiles
      ? ({
          listProjectTools: async () => ({ tools: overrides.dotAgentsTools ?? [], packs: [] }),
          projectAgentsRoot: async () => overrides.projectAgentsRoot ?? null,
        } as any)
      : undefined,
    querySkills: overrides.skills ? ({ execute: async () => [overrides.skills, null] } as any) : undefined,
    queryMcps: overrides.mcps ? ({ execute: async () => overrides.mcps } as any) : undefined,
  };
}

function buildFixture(overrides: FixtureOverrides = {}) {
  const registryMap = overrides.registry ?? DEFAULT_REGISTRY;
  const toolCatalog = overrides.tools ?? DEFAULT_TOOL_CATALOG;
  const createAgent = { execute: mock(async (data: any) => ({ id: 'new-agent', ...data })) };
  const updateAgent = { execute: mock(async (_id: string, data: any) => ({ id: _id, name: data.name ?? 'Updated', ...data })) };
  const deleteAgent = { execute: mock(async () => ({ id: 'agent-1', name: 'Deleted' })) };
  const agentsById = overrides.agentsById ?? {};
  const { hookLoader, writeAgentBindings, readAgentBindings } = buildHookMocks(overrides);
  const optionalDeps = buildOptionalServiceDeps(overrides);
  const service = new DotAgentsAgentCapabilityService(
    { get: (name: string) => registryMap[name] } as any,
    { execute: async () => overrides.agents ?? [] } as any,
    { execute: async (id: string) => agentsById[id] ?? null } as any,
    { execute: async () => toolCatalog } as any,
    createAgent as any,
    updateAgent as any,
    deleteAgent as any,
    new WorkspaceToolsMappers(),
    optionalDeps.modelsRepo,
    optionalDeps.dotAgentsToolFiles,
    optionalDeps.querySkills,
    optionalDeps.queryMcps,
    hookLoader,
  );
  return { service, api: service.build() as any, createAgent, updateAgent, deleteAgent, writeAgentBindings, readAgentBindings };
}

describe('DotAgentsAgentCapabilityService', () => {
  it('inherits caller executionSequence when create_agent omits modelId and executionSequence', async () => {
    const { api, createAgent } = buildFixture({
      agentsById: {
        'caller-1': { id: 'caller-1', name: 'Caller', executionSequence: [{ type: 'model', id: MODEL_CALLER }] },
      },
    });

    await api.create({ name: 'Worker', description: 'Builds code', systemPrompt: 'Work' }, 'proj-1', 'caller-1');

    expect(createAgent.execute).toHaveBeenCalledTimes(1);
    expect(createAgent.execute.mock.calls[0][0].executionSequence).toEqual([{ type: 'model', id: MODEL_CALLER }]);
  });

  it('falls back to project lilkagent and then to the first configured generative model', async () => {
    const withLilkagent = buildFixture({
      agents: [{ id: 'lk-1', name: 'lilkagent', scopeProjectId: 'proj-1', model: { id: MODEL_LILKAGENT }, fallbackModelIds: [] }],
    });
    await withLilkagent.api.create({ name: 'Reviewer', description: 'Reviews', systemPrompt: 'Review' }, 'proj-1', null);
    expect(withLilkagent.createAgent.execute.mock.calls[0][0].executionSequence).toEqual([{ type: 'model', id: MODEL_LILKAGENT }]);

    const withModels = buildFixture({
      models: [
        { id: 'embed-1', interactionKind: 'embedding', provider: { configurationRequired: false } },
        { id: 'unconfigured', interactionKind: 'generative', provider: { configurationRequired: true, apiKey: '' } },
        { id: MODEL_CONFIGURED, interactionKind: 'generative', provider: { configurationRequired: true, apiKey: 'sk-test' } },
      ],
    });
    await withModels.api.create({ name: 'FallbackAgent', description: 'Runs', systemPrompt: 'Run' }, 'proj-1', null);
    expect(withModels.createAgent.execute.mock.calls[0][0].executionSequence).toEqual([{ type: 'model', id: MODEL_CONFIGURED }]);
  });

  it('resolves both canonical tool names and UUIDs in create_agent and rejects unknown entries clearly', async () => {
    const { api, createAgent } = buildFixture();

    const created = await api.create(
      {
        name: 'Implementer',
        description: 'Codes',
        systemPrompt: 'Code',
        modelId: MODEL_CALLER,
        toolIds: ['file_read', TOOL_SHELL_ID],
        toolNames: ['custom_local'],
      },
      'proj-1',
    );

    expect(created.grantedToolCount).toBe(3);
    expect(createAgent.execute.mock.calls[0][0].toolCallPermissions).toEqual([
      { kind: ToolCallPermissionKind.TOOL, toolId: TOOL_READ_ID },
      { kind: ToolCallPermissionKind.TOOL, toolId: TOOL_SHELL_ID },
      { kind: ToolCallPermissionKind.TOOL, toolId: TOOL_CUSTOM_OWN_ID },
    ]);

    await expect(
      api.create({ name: 'Bad', description: 'Bad', systemPrompt: 'Bad', modelId: MODEL_CALLER, toolIds: ['nonexistent_tool'] }, 'proj-1'),
    ).rejects.toThrow(/Tool\(s\) not found:.*"nonexistent_tool".*list_assignable_tools/);
  });

  it('collects ALL invalid toolIds in one error with fuzzy suggestions and WORKSPACE_TOOL_NOT_FOUND code', async () => {
    const { api } = buildFixture();

    let caught: (Error & { code?: string; details?: Record<string, unknown> }) | null = null;
    try {
      await api.create(
        {
          name: 'BadAgent',
          description: 'Bad',
          systemPrompt: 'Bad',
          modelId: MODEL_CALLER,
          toolIds: ['file_read', 'file_raed', 'run_shel', 'completely_unknown_xyz'],
        },
        'proj-1',
      );
    } catch (error) {
      caught = error as Error & { code?: string; details?: Record<string, unknown> };
    }

    expect(caught).not.toBeNull();
    expect(caught?.code).toBe('WORKSPACE_TOOL_NOT_FOUND');
    expect(caught?.message).toContain('"file_raed"');
    expect(caught?.message).toContain('file_read');
    expect(caught?.message).toContain('"run_shel"');
    expect(caught?.message).toContain('run_shell');
    expect(caught?.message).toContain('"completely_unknown_xyz"');

    // Verify WorkspaceToolDispatcher classifies the thrown error as WORKSPACE_TOOL_NOT_FOUND.
    const dispatcher = new WorkspaceToolDispatcher(
      { debug() {}, error() {} } as any,
      {
        values: () => [
          {
            name: 'create_agent',
            group: 'harness-control',
            execute: () =>
              api.create({ name: 'Bad', description: 'Bad', systemPrompt: 'Bad', modelId: MODEL_CALLER, toolIds: ['file_raed', 'run_shel'] }, 'proj-1'),
          },
        ],
      } as any,
    );
    const dispatched = (await dispatcher.execute('create_agent', {})) as { success: boolean; code: string; error: string };
    expect(dispatched.success).toBe(false);
    expect(dispatched.code).toBe('WORKSPACE_TOOL_NOT_FOUND');
    expect(dispatched.error).toContain('"file_raed"');
    expect(dispatched.error).toContain('"run_shel"');
  });

  it('persists temperature, skills/skillIds, mcpIds, hookPack, and context injection flags in create_agent and update_agent', async () => {
    const { api, createAgent, updateAgent, writeAgentBindings } = buildFixture({
      skills: [
        { id: SKILL_HARNESS_ID, name: 'Lilka Harness Engineer', originProjectId: null },
        { id: SKILL_REVIEW_ID, name: 'Code Review Playbook', originProjectId: 'proj-1' },
      ],
      mcps: [
        { id: MCP_GITHUB_ID, name: 'github', originProjectId: 'proj-1' },
        { id: MCP_FOREIGN_ID, name: 'foreign-mcp', originProjectId: 'proj-2' },
      ],
      hookPacks: [{ slug: 'safety-pack' }],
      agentsById: {
        'agent-1': {
          id: 'agent-1',
          name: 'Reviewer',
          description: 'Reviews',
          systemPrompt: 'Review',
          temperature: 0.2,
          scopeProjectId: 'proj-1',
          toolCallPermissions: [
            { kind: ToolCallPermissionKind.TOOL, toolId: TOOL_READ_ID },
            { kind: ToolCallPermissionKind.SKILL, skillId: SKILL_HARNESS_ID },
            { kind: ToolCallPermissionKind.MCP, mcpId: MCP_GITHUB_ID },
          ],
        },
      },
    });

    const created = await api.create(
      {
        name: 'AdversarialReviewer',
        description: 'Strict reviewer',
        systemPrompt: 'Audit diffs',
        modelId: MODEL_CALLER,
        temperature: 0.1,
        toolIds: ['file_read'],
        skills: ['lilka-harness-engineer', 'Code Review Playbook'],
        mcpIds: ['github'],
        hookPack: 'safety-pack',
        injectProjectMemory: false,
        injectUserMemory: false,
        injectKnowledgeContext: true,
        injectSkillMarkdown: false,
      },
      'proj-1',
    );

    expect(created).toMatchObject({
      grantedToolCount: 1,
      grantedSkillCount: 2,
      grantedMcpCount: 1,
      hookPack: 'safety-pack',
    });
    expect(createAgent.execute.mock.calls[0][0]).toMatchObject({
      temperature: 0.1,
      injectProjectMemory: false,
      injectUserMemory: false,
      injectKnowledgeContext: true,
      injectSkillMarkdown: false,
      toolCallPermissions: [
        { kind: ToolCallPermissionKind.TOOL, toolId: TOOL_READ_ID },
        { kind: ToolCallPermissionKind.SKILL, skillId: SKILL_HARNESS_ID },
        { kind: ToolCallPermissionKind.SKILL, skillId: SKILL_REVIEW_ID },
        { kind: ToolCallPermissionKind.MCP, mcpId: MCP_GITHUB_ID },
      ],
    });
    expect(writeAgentBindings).toHaveBeenCalledWith({
      projectId: 'proj-1',
      agentName: 'AdversarialReviewer',
      hookPack: 'safety-pack',
    });

    const updated = await api.update('proj-1', {
      id: 'agent-1',
      temperature: 0.3,
      skillIds: [SKILL_REVIEW_ID],
      hookPack: null,
      injectSkillMarkdown: true,
    });

    expect(updated).toMatchObject({
      grantedSkillCount: 1,
      hookPack: null,
    });
    expect(updateAgent.execute.mock.calls[0][1]).toMatchObject({
      temperature: 0.3,
      injectSkillMarkdown: true,
      toolCallPermissions: [
        { kind: ToolCallPermissionKind.TOOL, toolId: TOOL_READ_ID },
        { kind: ToolCallPermissionKind.MCP, mcpId: MCP_GITHUB_ID },
        { kind: ToolCallPermissionKind.SKILL, skillId: SKILL_REVIEW_ID },
      ],
    });

    // Reject unknown hookPack, unknown skill, and foreign-project MCP cleanly.
    await expect(api.create({ name: 'X', description: 'X', systemPrompt: 'X', modelId: MODEL_CALLER, hookPack: 'missing-pack' }, 'proj-1')).rejects.toThrow(
      /Hook pack "missing-pack" not found/,
    );
    await expect(api.create({ name: 'X', description: 'X', systemPrompt: 'X', modelId: MODEL_CALLER, mcpIds: ['foreign-mcp'] }, 'proj-1')).rejects.toThrow(
      /MCP\(s\) not found.*"foreign-mcp"/,
    );

    const inspected = await api.get('proj-1', 'agent-1');
    expect(inspected.temperature).toBe(0.2);
    expect(inspected.hookPack).toBe('safety-pack');
  });

  it('supports toolIds/toolNames in update_agent while preserving non-TOOL permissions', async () => {
    const { api, updateAgent } = buildFixture({
      agentsById: {
        'agent-1': {
          id: 'agent-1',
          name: 'Reviewer',
          scopeProjectId: 'proj-1',
          toolCallPermissions: [
            { kind: ToolCallPermissionKind.TOOL, toolId: TOOL_SHELL_ID },
            { kind: ToolCallPermissionKind.SKILL, skillId: 'skill-1' },
            { kind: ToolCallPermissionKind.MCP, mcpId: 'mcp-1' },
          ],
        },
      },
    });

    const updated = await api.update('proj-1', { id: 'agent-1', toolIds: ['file_read'] });

    expect(updated.grantedToolCount).toBe(1);
    expect(updateAgent.execute.mock.calls[0][1].toolCallPermissions).toEqual([
      { kind: ToolCallPermissionKind.SKILL, skillId: 'skill-1' },
      { kind: ToolCallPermissionKind.MCP, mcpId: 'mcp-1' },
      { kind: ToolCallPermissionKind.TOOL, toolId: TOOL_READ_ID },
    ]);
  });

  it('treats wildcard queries as list-all and filters out non-selectable and foreign-project custom tools in list_assignable_tools', async () => {
    const { api } = buildFixture();

    for (const query of ['', '*', '.*', '.+', '  *  ']) {
      const result = await api.listTools({ query }, 'proj-1');
      const names = result.tools.map((tool: any) => tool.name);
      expect(names).toEqual(['custom_local', 'file_read', 'run_shell']);
      expect(names).not.toContain('read_skill');
      expect(names).not.toContain('custom_foreign');
    }
  });

  it('forwards the force option from delete to DeleteAgentUseCase', async () => {
    const { api, deleteAgent } = buildFixture({
      agentsById: { 'agent-1': { id: 'agent-1', name: 'Worker', scopeProjectId: 'proj-1' } },
    });

    await api.delete('proj-1', 'agent-1', true);
    expect(deleteAgent.execute).toHaveBeenCalledWith('agent-1', { force: true });
  });

  it('lists and accepts hot-reloaded .agents/tools/ definitions without throwing Unknown tool', async () => {
    const dotAgentsTools = [
      {
        slug: 'verify_constraints',
        packSlug: 'verification',
        definition: {
          name: 'verify_constraints',
          description: 'Project verifier tool',
          parametersSchema: { properties: { targetPath: { description: 'Path to check' } } },
        },
      },
    ];
    const { api, createAgent } = buildFixture({ dotAgentsTools });

    const listed = await api.listTools({ query: 'verify' }, 'proj-1');
    expect(listed.tools.map((t: any) => t.name)).toEqual(['verify_constraints']);

    const created = await api.create(
      {
        name: 'Reviewer',
        description: 'Reviews code',
        systemPrompt: 'Review',
        modelId: MODEL_CALLER,
        toolIds: ['file_read', 'verify_constraints'],
      },
      'proj-1',
    );
    expect(created.grantedToolCount).toBe(1);
    expect(createAgent.execute.mock.calls[0][0].toolCallPermissions).toEqual([{ kind: ToolCallPermissionKind.TOOL, toolId: TOOL_READ_ID }]);
  });

  it('ensureAgent reuses existing agent by name in scope or creates inheriting caller model', async () => {
    const { service, createAgent } = buildFixture({
      agents: [
        { id: 'proj-worker', name: 'Implementer', scopeProjectId: 'proj-1' },
        { id: 'global-worker', name: 'GlobalReviewer', scopeProjectId: null },
      ],
      agentsById: {
        'caller-1': { id: 'caller-1', name: 'Caller', executionSequence: [{ type: 'model', id: MODEL_CALLER }] },
      },
    });

    const reusedProject = await service.ensureAgent({ name: 'implementer', description: 'Writes code', systemPrompt: 'Write code' }, 'proj-1', 'caller-1');
    expect(reusedProject).toEqual({ id: 'proj-worker', name: 'Implementer', action: 'reused' });
    expect(createAgent.execute).not.toHaveBeenCalled();

    const reusedGlobal = await service.ensureAgent({ name: 'GlobalReviewer', description: 'Reviews globally', systemPrompt: 'Review' }, null, 'caller-1');
    expect(reusedGlobal).toEqual({ id: 'global-worker', name: 'GlobalReviewer', action: 'reused' });
    expect(createAgent.execute).not.toHaveBeenCalled();

    const createdNew = await service.ensureAgent(
      { name: 'SecurityAuditor', description: 'Audits diffs', systemPrompt: 'Audit', toolNames: ['file_read'] },
      'proj-1',
      'caller-1',
    );
    expect(createdNew).toMatchObject({ id: 'new-agent', name: 'SecurityAuditor', action: 'created', grantedToolCount: 1 });
    expect(createAgent.execute).toHaveBeenCalledTimes(1);
    expect(createAgent.execute.mock.calls[0][0].executionSequence).toEqual([{ type: 'model', id: MODEL_CALLER }]);

    const forcedNew = await service.ensureAgent(
      { name: 'Implementer', description: 'Duplicate allowed', systemPrompt: 'Code', reuseExisting: false },
      'proj-1',
      'caller-1',
    );
    expect(forcedNew.action).toBe('created');
    expect(createAgent.execute).toHaveBeenCalledTimes(2);
  });

  it('accepts tools alias, inherits caller topP and reasoningEffort, and supports generativeUiEnabled', async () => {
    const { api, createAgent } = buildFixture({
      agentsById: {
        'caller-1': {
          id: 'caller-1',
          name: 'Caller',
          topP: 0.92,
          reasoningEffort: 0.75,
          executionSequence: [{ type: 'model', id: MODEL_CALLER }],
        },
      },
    });

    const created = await api.create(
      {
        name: 'LineWorker',
        description: 'Runs station work',
        systemPrompt: 'Work cleanly',
        tools: ['file_read', 'run_shell'],
        injectUserMemory: false,
        generativeUiEnabled: false,
      },
      'proj-1',
      'caller-1',
    );

    expect(created.grantedToolCount).toBe(2);
    expect(createAgent.execute.mock.calls[0][0]).toMatchObject({
      topP: 0.92,
      reasoningEffort: 0.75,
      injectUserMemory: false,
      generativeUiEnabled: false,
      toolCallPermissions: [
        { kind: ToolCallPermissionKind.TOOL, toolId: TOOL_READ_ID },
        { kind: ToolCallPermissionKind.TOOL, toolId: TOOL_SHELL_ID },
      ],
    });

    // Explicit null overrides caller inheritance cleanly
    await api.create(
      {
        name: 'OverrideWorker',
        description: 'Custom sampling',
        systemPrompt: 'Work',
        topP: null,
        reasoningEffort: 0.25,
      },
      'proj-1',
      'caller-1',
    );
    expect(createAgent.execute.mock.calls[1][0]).toMatchObject({
      topP: null,
      reasoningEffort: 0.25,
    });
  });

  it('ensureAgent reconciles a stale 0-tool reused agent when caller provides tools or systemPrompt, while leaving healthy agents untouched', async () => {
    const staleAgent = {
      id: 'stale-worker',
      name: 'StaleWorker',
      scopeProjectId: 'proj-1',
      systemPrompt: 'Old prompt',
      toolCallPermissions: [],
    };
    const healthyAgent = {
      id: 'healthy-worker',
      name: 'HealthyWorker',
      scopeProjectId: 'proj-1',
      systemPrompt: 'Existing healthy prompt',
      toolCallPermissions: [{ kind: ToolCallPermissionKind.TOOL, toolId: TOOL_READ_ID }],
    };
    const { service, updateAgent } = buildFixture({
      agents: [staleAgent, healthyAgent],
      agentsById: {
        'stale-worker': staleAgent,
        'healthy-worker': healthyAgent,
      },
    });

    const reconciled = await service.ensureAgent(
      {
        name: 'StaleWorker',
        description: 'Reconciled worker',
        systemPrompt: 'Fresh accurate prompt',
        tools: ['file_read', 'run_shell'],
      },
      'proj-1',
    );
    expect(reconciled).toEqual({
      id: 'stale-worker',
      name: 'StaleWorker',
      action: 'reused',
      grantedToolCount: 2,
    });
    expect(updateAgent.execute).toHaveBeenCalledTimes(1);
    expect(updateAgent.execute.mock.calls[0][1]).toMatchObject({
      systemPrompt: 'Fresh accurate prompt',
      toolCallPermissions: [
        { kind: ToolCallPermissionKind.TOOL, toolId: TOOL_READ_ID },
        { kind: ToolCallPermissionKind.TOOL, toolId: TOOL_SHELL_ID },
      ],
    });

    // Healthy agent with existing tools is reused as-is without overwriting
    const untouched = await service.ensureAgent(
      {
        name: 'HealthyWorker',
        description: 'Ignored',
        systemPrompt: 'Different prompt',
        tools: ['run_shell'],
      },
      'proj-1',
    );
    expect(untouched).toEqual({ id: 'healthy-worker', name: 'HealthyWorker', action: 'reused' });
    expect(updateAgent.execute).toHaveBeenCalledTimes(1);
  });

  it('resolves defaultSkills best-effort, silently skips unseeded entries, and yields to explicit skills: []', async () => {
    const { api, createAgent } = buildFixture({
      skills: [
        { id: SKILL_HARNESS_ID, name: 'Lilka Station Implementer', originProjectId: null },
        { id: SKILL_REVIEW_ID, name: 'Lilka Station Quality Reviewer', originProjectId: null },
      ],
    });

    // Best-effort: attaches seeded default skills and silently skips missing ones
    const withDefaults = await api.create(
      {
        name: 'StationWorker',
        description: 'Implements changes',
        systemPrompt: 'Implement cleanly',
        modelId: MODEL_CALLER,
        defaultSkills: ['lilka-station-implementer', 'Unseeded Missing Skill'],
      },
      'proj-1',
    );
    expect(withDefaults.grantedSkillCount).toBe(1);
    expect(createAgent.execute.mock.calls[0][0].toolCallPermissions).toEqual([{ kind: ToolCallPermissionKind.SKILL, skillId: SKILL_HARNESS_ID }]);

    // Unseeded-only defaultSkills yields undefined permissions without throwing
    const withUnseededOnly = await api.create(
      {
        name: 'IsolatedWorker',
        description: 'Isolated DB test',
        systemPrompt: 'Work',
        modelId: MODEL_CALLER,
        defaultSkills: ['Totally Missing Skill'],
      },
      'proj-1',
    );
    expect(withUnseededOnly.grantedSkillCount).toBeUndefined();
    expect(createAgent.execute.mock.calls[1][0].toolCallPermissions).toBeUndefined();

    // Explicit skills: [] opts out of defaultSkills
    const optedOut = await api.create(
      {
        name: 'OptOutWorker',
        description: 'No skills wanted',
        systemPrompt: 'Work',
        modelId: MODEL_CALLER,
        skills: [],
        defaultSkills: ['Lilka Station Implementer'],
      },
      'proj-1',
    );
    expect(optedOut.grantedSkillCount).toBe(0);
    expect(createAgent.execute.mock.calls[2][0].toolCallPermissions).toEqual([]);

    // Explicit unknown skill still fails fast even if defaultSkills is also supplied
    await expect(
      api.create(
        {
          name: 'StrictWorker',
          description: 'Strict validation',
          systemPrompt: 'Work',
          modelId: MODEL_CALLER,
          skills: ['Missing Explicit Skill'],
          defaultSkills: ['Lilka Station Implementer'],
        },
        'proj-1',
      ),
    ).rejects.toThrow(/Skill\(s\) not found.*"Missing Explicit Skill"/);
  });

  it('auto-projects AGENT.md and retries writeAgentBindings when applyHookPackBinding hits AGENT_MD_NOT_FOUND', async () => {
    const sandbox = await mkdtemp(join(tmpdir(), 'lilka-agent-projection-'));
    try {
      const projectAgentsRoot = join(sandbox, '.agents');
      let attempts = 0;
      const { api, writeAgentBindings } = buildFixture({
        projectAgentsRoot,
        hookPacks: [{ slug: 'safety-pack' }],
        writeAgentBindings: async (input: { projectId: string | null; agentName: string; hookPack?: string | null }) => {
          attempts += 1;
          const expectedFile = join(projectAgentsRoot, 'agents', 'quality-gate-reviewer', 'AGENT.md');
          const content = await readFile(expectedFile, 'utf8').catch(() => null);
          if (content === null) {
            throw new Error(`AGENT_MD_NOT_FOUND:${input.agentName}`);
          }
          return { hookPack: input.hookPack ?? null };
        },
      });

      const created = await api.create(
        {
          name: 'Quality Gate Reviewer',
          description: 'Reviews diffs strictly',
          systemPrompt: 'Audit every line carefully.',
          modelId: MODEL_CALLER,
          hookPack: 'safety-pack',
        },
        'proj-1',
      );

      expect(created.hookPack).toBe('safety-pack');
      expect(created.hookPackWarning).toBeUndefined();
      expect(attempts).toBe(2);
      expect(writeAgentBindings).toHaveBeenCalledTimes(2);

      const projectedContent = await readFile(join(projectAgentsRoot, 'agents', 'quality-gate-reviewer', 'AGENT.md'), 'utf8');
      expect(projectedContent).toContain('name: Quality Gate Reviewer');
      expect(projectedContent).toContain('hook_pack: safety-pack');
      expect(projectedContent).toContain('Audit every line carefully.');
    } finally {
      await rm(sandbox, { recursive: true, force: true });
    }
  });
});
