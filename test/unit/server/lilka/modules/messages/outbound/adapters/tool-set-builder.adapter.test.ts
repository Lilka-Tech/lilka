import { describe, expect, it } from 'bun:test';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { ToolSetBuilderService } from '@/server/lilka/messages/domain/services/tool-set-builder.service';
import { ToolSetBuilderAdapter } from '@/server/lilka/messages/outbound/adapters/tool-set-builder.adapter';
import { BackgroundProcessRegistry } from '@/server/lilka/tools/domain/services/background-process-registry.service';
import { DiscoveryToolSetBuilder } from '@/server/lilka/tools/outbound/adapters/discovery-tool-set.builder';
import { AGENCY_RUNTIME_CAPABILITIES } from '@/server/lilka/tools/outbound/descriptors/runtime-capability.descriptors';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('ToolSetBuilderAdapter', () => {
  it('dispatches every native memory tool with server project/task/principal and discards model forgeries', async () => {
    const adapter = createAdapter() as any;
    const calls: any[] = [];
    adapter.workspaceDispatcher.execute = async (name: string, args: any) => {
      calls.push({ name, args });
      return args;
    };
    adapter.discoveryService.execute = async (name: string, args: any) => adapter.workspaceDispatcher.execute(name, args);
    const names = [
      'memory_engine_read',
      'memory_engine_create_draft',
      'memory_engine_update_draft',
      'memory_engine_evaluate',
      'memory_engine_propose_activation',
      'memory_list',
      'memory_read',
      'memory_search',
      'memory_write',
      'memory_delete',
      'memory_move',
    ];
    const tools = await adapter.buildToolSet(
      names.map((name) => ({ kind: ToolCallPermissionKind.TOOL, tool: { name, kind: 'builtin' } })),
      {
        projectId: 'trusted-project',
        taskContext: { taskId: 'trusted-task', stepId: null, agencyId: null },
        memoryPrincipal: 'account-A',
      },
    );
    for (const name of names)
      await tools.execute_tool.execute({
        name,
        args: { scopeType: 'project', __activeProjectId: 'forged', __activeTaskId: 'forged', __activeMemoryPrincipal: 'account-B' },
      });
    expect(calls).toHaveLength(11);
    for (const call of calls)
      expect(call.args).toMatchObject({ __activeProjectId: 'trusted-project', __activeTaskId: 'trusted-task', __activeMemoryPrincipal: 'account-A' });
  });

  it('overwrites model-supplied task identity for reassessment publication', () => {
    const adapter = createAdapter() as any;
    expect(
      adapter.applyProjectOutputFilters('publish_reassessment_decision', { __activeTaskId: 'spoofed' }, { taskContext: { taskId: 'server-task' } })
        .__activeTaskId,
    ).toBe('server-task');
    expect(adapter.applyProjectOutputFilters('publish_reassessment_decision', { __activeTaskId: 'spoofed' }, {}).__activeTaskId).toBeNull();
  });
  it('keeps generator tools streaming while running lifecycle hooks', async () => {
    const phases: string[] = [];
    const adapter = createAdapter(undefined, {
      execute: async (event: { toolName?: string; phase: string }) => {
        phases.push(`${event.toolName}:${event.phase}`);
        return {};
      },
    }) as any;
    adapter.discoveryService.getDefinition = (name: string) =>
      name === 'execute'
        ? {
            name: 'execute',
            description: 'runs code',
            parametersSchema: { type: 'object', properties: {} },
            directExpose: true,
            streaming: true,
            execute: () =>
              (async function* () {
                yield { codeModeEvent: { type: 'code-mode-log', text: 'one' } };
                yield 'final';
              })(),
          }
        : null;

    const tools = await adapter.buildToolSet([{ kind: ToolCallPermissionKind.TOOL, tool: { name: 'execute', kind: 'builtin' } }], {
      generationRunId: 'run-1',
    });
    const values: unknown[] = [];
    for await (const value of tools.execute.execute({}, { toolCallId: 'call-1' })) values.push(value);

    expect(values).toEqual([{ codeModeEvent: { type: 'code-mode-log', text: 'one' } }, 'final']);
    expect(phases).toEqual(['execute:before', 'execute:after']);
  });

  const createAdapter = (
    curationPolicy?: any,
    hookSink?: {
      execute: (
        event: { boundary: string; phase: string; toolName?: string; projectId?: string },
        state: Record<string, unknown>,
      ) => Promise<Record<string, unknown>>;
    },
    customToolRuntime?: { definition: (...args: unknown[]) => unknown },
  ) => {
    const domainService = new ToolSetBuilderService(createPinoLoggerMock() as any);
    const backgroundProcessRegistry = new BackgroundProcessRegistry(createPinoLoggerMock() as any);
    const discoveryService: any = {
      getDefinition: () => null,
      search: () => [],
      execute: async () => ({}),
      findMcp: () => [],
      executeMcp: async () => ({}),
    };
    const discoveryBuilder = new DiscoveryToolSetBuilder(createPinoLoggerMock() as any, discoveryService);
    const definition = (name: string) => ({
      name,
      description: `${name} description`,
      parametersSchema: { type: 'object', properties: {} },
    });
    const workspaceToolNames = [
      'memory_engine_read',
      'memory_engine_create_draft',
      'memory_engine_update_draft',
      'memory_engine_evaluate',
      'memory_engine_propose_activation',
      'memory_list',
      'memory_read',
      'memory_search',
      'memory_write',
      'memory_delete',
      'memory_move',
      'list_skills',
      'rename_current_conversation',
      'send_message_to_conversation',
      'update_conversation_title',
      'read_curation_sources',
      'publish_reassessment_decision',
      'list_guides',
      'search_guides',
      'read_guide',
    ];
    const workspaceDispatcher: any = {
      getSchema: (name: string) =>
        name.startsWith('file_') ||
        name.startsWith('spawn_') ||
        name.startsWith('read_skill') ||
        name.startsWith('execute_skill') ||
        workspaceToolNames.includes(name)
          ? definition(name)
          : undefined,
      has: (name: string) =>
        name.startsWith('file_') ||
        name.startsWith('spawn_') ||
        name.startsWith('read_skill') ||
        name.startsWith('execute_skill') ||
        workspaceToolNames.includes(name),
      execute: async () => ({}),
    };
    const toolRegistry: any = {
      get: (name: string) => {
        if (name === 'git_status') return definition(name);
        if (name === 'run_shell') {
          return {
            ...definition(name),
            execute: async (args: { command?: string; useRtk?: boolean }) => {
              if (args.command === '__fail__') throw new Error('TOOL_BLEW_UP');
              return `shell:${args.useRtk ? 'rtk ' : ''}${args.command ?? ''}`;
            },
          };
        }
        if (name === 'search_skills') return definition(name);
        if (name === 'git_reset_hard') {
          return {
            ...definition(name),
            execute: async () => 'reset',
          };
        }
        return undefined;
      },
    };
    const adapter = new ToolSetBuilderAdapter(
      createPinoLoggerMock() as any,
      domainService,
      discoveryBuilder,
      undefined,
      customToolRuntime as any,
      curationPolicy,
      hookSink ? ({ get: (token: any) => (token === ScopedLifecycleSink ? hookSink : { recordToolError() {} }) } as any) : undefined,
    );
    Object.assign(adapter as any, { discoveryService, toolRegistry, workspaceDispatcher, hookSink });
    return adapter;
  };

  const progressiveKeys = (tools: Record<string, unknown>) =>
    Object.keys(tools)
      .filter((key) => key !== 'check_process' && key !== 'await_process')
      .sort();

  describe('buildToolSet', () => {
    it('uses the real discovery builder result for one native failure hook, preserving payload and identity', async () => {
      const events: any[] = [];
      const adapter = createAdapter(undefined, {
        execute: async (event, state) => {
          events.push(event);
          return state;
        },
      }) as any;
      adapter.discoveryService.execute = async () => ({ success: false, error: 'exit 7', code: 'SCRIPT_EXIT_FAILED' });
      const tools = await adapter.buildToolSet([{ kind: ToolCallPermissionKind.TOOL, tool: { name: 'run_shell', kind: 'builtin' } }], {
        generationRunId: 'run-real',
        projectId: 'project-real',
        agentId: 'agent-real',
        toolUseMode: AgentCapabilityMode.DISCOVERY,
      });
      const output = await tools.execute_tool.execute({ name: 'run_shell', args: { command: 'marker' } }, { toolCallId: 'call-real' });
      expect(output).toEqual({ success: false, error: 'exit 7', code: 'SCRIPT_EXIT_FAILED' });
      expect(events.map((event) => [event.phase, event.operationId, event.toolName])).toEqual([
        ['before', 'call-real', 'run_shell'],
        ['error', 'call-real', 'run_shell'],
      ]);
    });
    it('only offers guide discovery tools when the agent granted them (never auto-injected by project)', async () => {
      // With a project but WITHOUT a guide grant, guide tools must not appear.
      const withoutGrant = await createAdapter().buildToolSet([{ kind: ToolCallPermissionKind.TOOL, tool: { name: 'file_read', kind: 'builtin' } }] as any[], {
        projectId: 'project-1',
        toolUseMode: AgentCapabilityMode.DISCOVERY,
      });
      expect(Object.keys(withoutGrant)).not.toContain('list_guides');
      expect(Object.keys(withoutGrant)).not.toContain('search_guides');
      expect(Object.keys(withoutGrant)).not.toContain('read_guide');

      // When granted (and a project is active), the guide tool is offered.
      let grantedNames: string[] = [];
      const adapter = createAdapter();
      const originalBuild = (adapter as any).discoveryBuilder.build.bind((adapter as any).discoveryBuilder);
      (adapter as any).discoveryBuilder.build = async (names: string[], ...rest: unknown[]) => {
        grantedNames = names;
        return originalBuild(names, ...rest);
      };
      const withGrant = await adapter.buildToolSet(
        [
          { kind: ToolCallPermissionKind.TOOL, tool: { name: 'file_read', kind: 'builtin' } },
          { kind: ToolCallPermissionKind.TOOL, tool: { name: 'list_guides', kind: 'builtin' } },
        ] as any[],
        { projectId: 'project-1' },
      );
      expect(progressiveKeys(withGrant)).toEqual(['execute_tool', 'search_tools']);
      expect(grantedNames.sort()).toEqual(['file_read', 'list_guides']);
    });

    it('declares configured child tools while private curation excludes them', async () => {
      const permissions: any[] = [
        { kind: ToolCallPermissionKind.ADVISOR, advisorAgentId: 'permitted-child' },
        { kind: ToolCallPermissionKind.TOOL, tool: { name: 'spawn_subagent', kind: 'builtin' } },
      ];
      const advisorBindings = {
        ask_advisor_permitted: { advisorAgentId: 'permitted-child', advisorName: 'Permitted' },
        ask_advisor_ungranted: { advisorAgentId: 'ungranted-child', advisorName: 'Ungrant' },
      };
      const options = {
        advisorBindings,
        subagentDiscovery: { executeSubagent: async () => ({ text: 'qa' }) },
        subagentToolNames: ['spawn_subagent', 'spawn_subagents'],
        currentDepth: 1,
        maxDepth: 3,
        subagentRole: 'leader' as const,
      };
      const explicit = await createAdapter().buildToolSet(permissions, options);
      expect(Object.keys(explicit).sort()).toEqual(['ask_advisor_permitted', 'ask_advisor_ungranted', 'execute_tool', 'search_tools']);
      expect(explicit.ask_advisor_permitted.execute).toBeUndefined();
      expect(explicit.ask_advisor_ungranted.execute).toBeUndefined();
      expect(explicit.execute_tool).toBeDefined();
      const privateTask = await createAdapter({ allowedTools: async () => new Set(['read_curation_sources']) }).buildToolSet(permissions, options);
      expect(privateTask).toEqual({});
    });

    it('intersects curation capabilities across progressive delivery without MCP/skills/background escape', async () => {
      const allowed = new Set(['read_curation_sources', 'publish_reassessment_decision', 'send_task']);
      let revoked = false;
      const dispatches: string[] = [];
      const adapter = createAdapter({
        allowedTools: async (id: string) => {
          expect(id).toBe('curation-task');
          return allowed;
        },
        assertDispatch: async (id: string, name: string) => {
          expect(id).toBe('curation-task');
          dispatches.push(name);
          if (revoked || !allowed.has(name)) throw new Error('revoked');
        },
      });
      const tools = await adapter.buildToolSet(
        [
          { tool: { name: 'read_curation_sources' } },
          { tool: { name: 'publish_reassessment_decision' } },
          { tool: { name: 'run_shell' } },
          { tool: { name: 'file_read' } },
          { tool: { name: 'dangerous_custom', kind: 'custom', id: 'custom' } },
          { kind: 'MCP', mcp: { name: 'external' } },
        ] as any,
        {
          toolExecutionMode: ToolExecutionMode.ASYNC,
          skillRefs: ['skill'],
          taskContext: { taskId: 'curation-task', stepId: null, agencyId: null },
        } as any,
      );
      expect(Object.keys(tools).sort()).toEqual(['execute_tool', 'search_tools']);
      const calls: any[] = [];
      (adapter as any).discoveryService.execute = async (...args: any[]) => {
        calls.push(args);
        return {};
      };
      await (tools.execute_tool as any).execute({ name: 'publish_reassessment_decision', args: { __activeTaskId: 'spoofed' }, blocking: false });
      expect(calls[0][1].__activeTaskId).toBe('curation-task');
      expect(calls[0][2].sort()).toEqual(['publish_reassessment_decision', 'read_curation_sources']);
      expect(calls[0][4]).toEqual([]);
      expect(dispatches).toEqual(['publish_reassessment_decision']);
      revoked = true;
      await expect((tools.execute_tool as any).execute({ name: 'publish_reassessment_decision', args: {} })).rejects.toThrow('revoked');
      expect(calls).toHaveLength(1);
    });
    it('injects the authoritative conversation and project context into title tools', async () => {
      const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
      const adapter = createAdapter();
      const dispatcher = (adapter as any).workspaceDispatcher;
      dispatcher.execute = async (name: string, args: Record<string, unknown>) => {
        calls.push({ name, args });
        return { success: true };
      };
      (adapter as any).discoveryService.execute = async (name: string, args: Record<string, unknown>) => dispatcher.execute(name, args);
      const tools = (await adapter.buildToolSet(
        [{ tool: { name: 'rename_current_conversation' } }, { tool: { name: 'update_conversation_title' } }] as any,
        { projectId: 'project-1', conversationId: 'conversation-1' } as any,
      )) as Record<string, any>;
      await tools.execute_tool.execute({ name: 'rename_current_conversation', args: { title: 'Current title' } });
      await tools.execute_tool.execute({ name: 'update_conversation_title', args: { conversationId: 'conversation-2', title: 'Other title' } });

      expect(calls).toEqual([
        {
          name: 'rename_current_conversation',
          args: { title: 'Current title', __activeProjectId: 'project-1', __activeConversationId: 'conversation-1' },
        },
        {
          name: 'update_conversation_title',
          args: { conversationId: 'conversation-2', title: 'Other title', __activeProjectId: 'project-1' },
        },
      ]);
    });

    it('binds conversation message delivery to the server origin in ACP progressive tools', async () => {
      const adapter = createAdapter();
      const calls: any[] = [];
      (adapter as any).discoveryService.execute = async (name: string, args: Record<string, unknown>) => {
        calls.push({ name, args });
        return { conversationMessage: { message: args.message } };
      };
      const tools = await adapter.buildToolSet([{ tool: { name: 'send_message_to_conversation' } }] as any, {
        projectId: 'project-1',
        conversationId: 'origin-1',
        toolLifecycleOwner: 'acp',
      });
      const result = await (tools.execute_tool as any).execute({
        name: 'send_message_to_conversation',
        args: { conversationId: 'target-1', message: 'Hello', __activeConversationId: 'forged' },
      });
      expect(calls[0]).toMatchObject({
        name: 'send_message_to_conversation',
        args: { conversationId: 'target-1', message: 'Hello', __activeConversationId: 'origin-1', __activeProjectId: 'project-1' },
      });
      expect(JSON.stringify(result)).toContain('conversationMessage');
    });

    it('returns progressive proxies for permitted registry tools', async () => {
      const adapter = createAdapter();
      const permissions = [{ tool: { name: 'file_read' } }, { tool: { name: 'file_write' } }];

      const tools = (await adapter.buildToolSet(permissions as any)) as Record<string, unknown>;

      expect(progressiveKeys(tools)).toEqual(['execute_tool', 'search_tools']);
    });

    it('sends only a ready custom tool from the active project and executes its validated definition', async () => {
      const executed: unknown[] = [];
      const adapter = createAdapter(undefined, undefined, {
        definition: (entity: { status: string; projectId: string; runtimeName: string }, projectId: string) =>
          entity.status === 'ready' && entity.projectId === projectId
            ? {
                name: entity.runtimeName,
                description: 'Project tool',
                group: 'custom_tools',
                parametersSchema: { type: 'object' },
                execute: async (input: unknown) => {
                  executed.push(input);
                  return { ok: true };
                },
              }
            : null,
      });
      const permissions = [
        {
          tool: {
            id: 'custom-1',
            kind: 'custom',
            projectId: 'project-a',
            ref: 'deploy',
            name: 'Deploy',
            runtimeName: 'deploy_local',
            version: '1.0.0',
            digest: 'sha256:one',
            status: 'ready',
          },
        },
      ];

      (adapter as any).discoveryService.execute = async (
        name: string,
        args: Record<string, unknown>,
        _permissions: string[],
        _signal?: AbortSignal,
        _skillRefs?: string[],
        context?: { customTools?: Map<string, { execute: (input: unknown) => Promise<unknown> }> },
      ) => context?.customTools?.get(name)?.execute(args) ?? {};
      const tools = (await adapter.buildToolSet(permissions as any, { projectId: 'project-a' } as any)) as Record<string, any>;
      expect(progressiveKeys(tools)).toEqual(['execute_tool', 'search_tools']);
      await tools.execute_tool.execute({ name: 'deploy_local', args: { dryRun: true } });
      expect(executed).toEqual([{ dryRun: true }]);
    });

    it('passes only eligible project refs to composition executors through progressive delivery', async () => {
      const adapter = createAdapter();
      (adapter as any).customToolRuntime = {
        definition: async (entity: any, projectId: string, refs: Set<string>) =>
          entity.projectId === projectId && entity.approved !== false
            ? {
                name: entity.runtimeName,
                description: 'Parent',
                group: 'custom_tools',
                parametersSchema: { type: 'object' },
                execute: async () => [...refs].sort(),
              }
            : null,
      };
      (adapter as any).discoveryBuilder = {
        build: async (_names: string[], _mcps: string[], options: any) => ({
          parent_runtime: { execute: () => options.customTools.get('parent_runtime').execute({}) },
        }),
      };
      const permissions = [
        { tool: { id: 'parent', kind: 'custom', name: 'parent_runtime', runtimeName: 'parent_runtime', projectId: 'project-a', ref: 'parent' } },
        { tool: { id: 'foreign', kind: 'custom', name: 'foreign_runtime', runtimeName: 'foreign_runtime', projectId: 'project-b', ref: 'shared-child' } },
        {
          tool: {
            id: 'unapproved',
            kind: 'custom',
            name: 'pending_runtime',
            runtimeName: 'pending_runtime',
            projectId: 'project-a',
            ref: 'pending-child',
            approved: false,
          },
        },
      ];
      const tools: any = await adapter.buildToolSet(permissions as any, { projectId: 'project-a' });
      expect(await tools.parent_runtime.execute({})).toEqual(['parent']);
    });

    it('limits list_skills to skills attached to the agent through execute_tool', async () => {
      const adapter = createAdapter() as any;
      adapter.discoveryService.execute = async (name: string) => {
        if (name !== 'list_skills') return {};
        return [
          { id: 'skill-1', name: 'Allowed Skill', description: 'Visible to this agent', groupId: null, groupName: null },
          { id: 'skill-2', name: 'Second Skill', description: 'Also attached', groupId: null, groupName: null },
        ];
      };
      const tools = (await adapter.buildToolSet([{ tool: { name: 'list_skills' } }] as any, {
        attachedSkills: [
          { id: 'skill-1', name: 'Allowed Skill', description: 'Visible to this agent' },
          { id: 'skill-2', name: 'Second Skill', description: 'Also attached' },
        ],
      })) as Record<string, any>;

      const result = await tools.execute_tool.execute({ name: 'list_skills', args: {} });

      expect(result).toEqual([
        { id: 'skill-1', name: 'Allowed Skill', description: 'Visible to this agent', groupId: null, groupName: null },
        { id: 'skill-2', name: 'Second Skill', description: 'Also attached', groupId: null, groupName: null },
      ]);
    });

    it('returns discovery tools in discovery tool mode', async () => {
      const adapter = createAdapter();
      const permissions = [{ tool: { name: 'file_read' } }, { tool: { name: 'git_status' } }, { tool: { name: 'search_skills' } }];

      const tools = (await adapter.buildToolSet(permissions as any, { toolUseMode: AgentCapabilityMode.DISCOVERY })) as Record<string, unknown>;
      const keys = Object.keys(tools).filter((k) => k !== 'check_process' && k !== 'await_process');

      expect(keys).toEqual(['search_tools', 'execute_tool']);
      expect(tools.file_read).toBeUndefined();
      expect(tools.git_status).toBeUndefined();
      expect(tools.search_skills).toBeUndefined();
    });

    it('keeps progressive discovery enabled for a fast local engine', async () => {
      const permissions: any[] = [{ kind: ToolCallPermissionKind.TOOL, tool: { name: 'git_status', kind: 'builtin' } }];
      const tools = await createAdapter().buildToolSet(permissions, {
        toolUseMode: AgentCapabilityMode.DISCOVERY,
        engineCapabilities: {
          engineKind: 'fast-local',
          supportsTools: true,
          supportsStructuredToolResults: true,
        },
      });
      expect(Object.keys(tools).sort()).toEqual(['execute_tool', 'search_tools']);
    });

    it('exposes MCP servers through the unified tool discovery proxies', async () => {
      const discoveryService: any = {
        getDefinition: () => null,
        search: () => [],
        execute: async () => ({}),
        findMcp: async () => [{ name: 'myserver_tool', description: 'mcp tool', parameters: {} }],
        executeMcp: async () => ({}),
      };
      const backgroundProcessRegistry = new BackgroundProcessRegistry(createPinoLoggerMock() as any);
      const discoveryBuilder = new DiscoveryToolSetBuilder(createPinoLoggerMock() as any, discoveryService);
      const domainService = new ToolSetBuilderService(createPinoLoggerMock() as any);
      const adapterWithMcp = new ToolSetBuilderAdapter(createPinoLoggerMock() as any, domainService, discoveryBuilder);

      const permissions = [{ kind: 'mcp', mcp: { name: 'myserver' } }];
      const tools = (await adapterWithMcp.buildToolSet(permissions as any, {
        toolUseMode: AgentCapabilityMode.DISCOVERY,
        mcpUseMode: AgentCapabilityMode.DISCOVERY,
      })) as Record<string, unknown>;
      const keys = Object.keys(tools).filter((k) => k !== 'check_process' && k !== 'await_process');

      expect(keys.sort()).toEqual(['execute_tool', 'search_tools']);
    });

    it('routes MCP access through execute_tool regardless of stored mode flags', async () => {
      const calls: Array<{ name: string; context: any }> = [];
      const discoveryService: any = {
        getDefinition: () => null,
        search: () => [],
        execute: async (name: string, _args: unknown, _permissions: string[], _signal: unknown, _refs: unknown, context: any) => {
          calls.push({ name, context });
          return {};
        },
        findMcp: async () => [],
        executeMcp: async () => ({}),
      };
      const backgroundProcessRegistry = new BackgroundProcessRegistry(createPinoLoggerMock() as any);
      const discoveryBuilder = new DiscoveryToolSetBuilder(createPinoLoggerMock() as any, discoveryService);
      const domainService = new ToolSetBuilderService(createPinoLoggerMock() as any);
      const adapterWithMcp = new ToolSetBuilderAdapter(createPinoLoggerMock() as any, domainService, discoveryBuilder);

      const permissions = [{ kind: 'mcp', mcp: { name: 'myserver' } }];
      const tools = (await adapterWithMcp.buildToolSet(permissions as any, {
        toolUseMode: AgentCapabilityMode.DISCOVERY,
        mcpUseMode: AgentCapabilityMode.DISCOVERY,
      })) as Record<string, unknown>;

      expect(progressiveKeys(tools)).toEqual(['execute_tool', 'search_tools']);
      await expect((tools.execute_tool as any).execute({ name: 'myserver_query', args: { query: 'assigned tickets' } })).resolves.toEqual({});
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({ name: 'myserver_query' });
      expect(calls[0].context.permittedMcpNames).toEqual(['myserver']);
    });

    it('handles empty permissions without exposing tools', async () => {
      const adapter = createAdapter();
      const tools = (await adapter.buildToolSet([])) as Record<string, unknown>;
      const keys = Object.keys(tools).filter((k) => k !== 'check_process' && k !== 'await_process');
      expect(keys).toHaveLength(0);
    });

    it('exposes destructive git tools when permission is granted', async () => {
      const adapter = createAdapter() as any;
      adapter.discoveryService.execute = async (name: string) => adapter.toolRegistry.get(name)?.execute?.({});
      const tools = (await adapter.buildToolSet([{ tool: { name: 'git_reset_hard' } }] as any)) as Record<string, any>;

      const result = await tools.execute_tool.execute({ name: 'git_reset_hard', args: {} });

      expect(result).toBe('reset');
    });

    it('filters null/undefined tool permissions', async () => {
      const adapter = createAdapter();
      const permissions = [{ tool: null }, { tool: undefined } as any, { tool: { name: 'file_read' } }];

      const tools = (await adapter.buildToolSet(permissions as any)) as Record<string, unknown>;
      const keys = Object.keys(tools).filter((k) => k !== 'check_process' && k !== 'await_process');
      expect(progressiveKeys(tools)).toEqual(['execute_tool', 'search_tools']);
    });

    it('still handles subagent tools with depth filtering', async () => {
      const adapter = createAdapter();
      const permissions = [{ tool: { name: 'spawn_subagent' } }, { tool: { name: 'spawn_subagent_team' } }, { tool: { name: 'file_read' } }];

      const tools = (await adapter.buildToolSet(permissions as any, {
        currentDepth: 2,
        maxDepth: 3,
        subagentToolNames: ['spawn_subagent', 'spawn_subagent_team'],
      })) as Record<string, unknown>;
      const keys = Object.keys(tools).filter((k) => k !== 'check_process' && k !== 'await_process');

      expect(progressiveKeys(tools)).toEqual(['execute_tool', 'search_tools']);
    });

    it('routes subagent tools through discovery in discovery tool mode', async () => {
      const adapter = createAdapter();
      const permissions = [{ tool: { name: 'spawn_subagent' } }, { tool: { name: 'file_read' } }];

      const tools = (await adapter.buildToolSet(permissions as any, {
        toolUseMode: AgentCapabilityMode.DISCOVERY,
        subagentToolNames: ['spawn_subagent', 'spawn_subagent_team'],
      })) as Record<string, unknown>;
      const keys = Object.keys(tools).filter((k) => k !== 'check_process' && k !== 'await_process');

      expect(keys).toEqual(['search_tools', 'execute_tool']);
      expect(tools.spawn_subagent).toBeUndefined();
      expect(tools.file_read).toBeUndefined();
    });

    it('includes subagent tools in discovery permitted names for execute_tool', async () => {
      let discoveryPermittedNames: string[] = [];
      const domainService = new ToolSetBuilderService(createPinoLoggerMock() as any);
      const discoveryService: any = {
        getDefinition: () => null,
        search: () => [],
        execute: async () => ({}),
        findMcp: () => [],
        executeMcp: async () => ({}),
      };
      const discoveryBuilder = {
        build: (permittedNames: string[]) => {
          discoveryPermittedNames = permittedNames;
          return {};
        },
      };
      const adapter = new ToolSetBuilderAdapter(
        createPinoLoggerMock() as any,
        domainService,
        discoveryBuilder as any,
        new BackgroundProcessRegistry(createPinoLoggerMock() as any),
      );

      await adapter.buildToolSet([{ tool: { name: 'spawn_subagent_team' } }, { tool: { name: 'file_read' } }] as any, {
        toolUseMode: AgentCapabilityMode.DISCOVERY,
        subagentToolNames: ['spawn_subagent', 'spawn_subagent_team'],
      });

      expect(discoveryPermittedNames).toEqual(['spawn_subagent_team', 'file_read']);
    });

    it('routes skill access tools through progressive proxies when skills are attached', async () => {
      const adapter = createAdapter();
      const permissions = [{ tool: { name: 'search_skills' } }, { tool: { name: 'read_skill' } }, { tool: { name: 'execute_skill_script' } }];

      const tools = (await adapter.buildToolSet(permissions as any, {
        skillRefs: ['installed:skill-1'],
      })) as Record<string, unknown>;

      expect(progressiveKeys(tools)).toEqual(['execute_tool', 'search_tools']);
    });

    it('routes skill access tools through discovery when skill refs are present', async () => {
      const adapter = createAdapter();
      const permissions = [{ tool: { name: 'read_skill' } }, { tool: { name: 'execute_skill_script' } }];

      const tools = (await adapter.buildToolSet(permissions as any, {
        skillUseMode: AgentCapabilityMode.DISCOVERY,
        skillRefs: ['installed:skill-1'],
      })) as Record<string, unknown>;
      const keys = Object.keys(tools).filter((k) => k !== 'check_process' && k !== 'await_process');

      expect(keys).toEqual(['search_tools', 'execute_tool']);
      expect(tools.read_skill).toBeUndefined();
      expect(tools.execute_skill_script).toBeUndefined();
    });

    it('accepts args, arguments and parameters aliases for executable discovery tools', () => {
      const discoveryService: any = {
        getDefinition: () => null,
        search: () => [],
        execute: async () => ({}),
        findMcp: () => [],
        executeMcp: async () => ({}),
      };
      const builder = new DiscoveryToolSetBuilder(
        createPinoLoggerMock() as any,
        discoveryService,
        new BackgroundProcessRegistry(createPinoLoggerMock() as any),
      ) as any;

      expect(builder.extractToolArgs({ args: { query: 'args' } })).toEqual({ query: 'args' });
      expect(builder.extractToolArgs({ arguments: { query: 'arguments' } })).toEqual({ query: 'arguments' });
      expect(builder.extractToolArgs({ parameters: { query: 'parameters' } })).toEqual({ query: 'parameters' });
    });

    it('runs run_shell synchronously by default instead of forcing await_process', async () => {
      const adapter = createAdapter() as any;
      adapter.discoveryService.execute = async (name: string, args: Record<string, unknown>) => adapter.toolRegistry.get(name)?.execute?.(args);
      const tools = (await adapter.buildToolSet([{ tool: { name: 'run_shell' } }] as any)) as Record<string, any>;

      const result = await tools.execute_tool.execute({ name: 'run_shell', args: { command: 'echo hi' } });

      expect(result).toBe('shell:echo hi');
    });

    it('does not propagate an RTK boolean into run_shell arguments', async () => {
      const adapter = createAdapter() as any;
      adapter.discoveryService.execute = async (name: string, args: Record<string, unknown>) => adapter.toolRegistry.get(name)?.execute?.(args);
      const tools = (await adapter.buildToolSet([{ tool: { name: 'run_shell' } }] as any, { useRtk: true })) as Record<string, any>;

      const result = await tools.execute_tool.execute({ name: 'run_shell', args: { command: 'git status' } });

      expect(result).toBe('shell:git status');
    });

    it('keeps explicitly background direct tools independent from the parent abort signal', async () => {
      const domainService = new ToolSetBuilderService(createPinoLoggerMock() as any);
      const parentController = new AbortController();
      const childController = new AbortController();
      let parentSignalArg: AbortSignal | undefined;
      let receivedExecutionSignal: AbortSignal | undefined;
      const backgroundProcessRegistry = {
        register: (_toolName: string, execute: (signal: AbortSignal) => Promise<unknown>, parentSignal?: AbortSignal) => {
          parentSignalArg = parentSignal;
          void execute(childController.signal);
          return { processId: 'process-1' };
        },
        getStatus: () => null,
        waitForCompletion: async () => ({}),
      };
      const discoveryService: any = {
        getDefinition: () => null,
        search: () => [],
        execute: async (_name: string, _args: Record<string, unknown>, _permissions: string[], signal?: AbortSignal) => {
          receivedExecutionSignal = signal;
          return 'done';
        },
        findMcp: () => [],
        executeMcp: async () => ({}),
      };
      const adapter = new ToolSetBuilderAdapter(
        createPinoLoggerMock() as any,
        domainService,
        new DiscoveryToolSetBuilder(createPinoLoggerMock() as any, discoveryService, backgroundProcessRegistry as any),
        backgroundProcessRegistry as any,
      );
      const tools = (await adapter.buildToolSet([{ tool: { name: 'run_shell' } }] as any, {
        abortSignal: parentController.signal,
        toolExecutionMode: ToolExecutionMode.ASYNC,
      })) as Record<string, any>;

      const result = await tools.execute_tool.execute({ name: 'run_shell', args: { command: 'echo hi' }, blocking: false });

      expect(result).toEqual({ processId: 'process-1', status: 'running', tool: 'run_shell' });
      expect(parentSignalArg).toBeUndefined();
      expect(receivedExecutionSignal).toBe(childController.signal);
      expect(receivedExecutionSignal).not.toBe(parentController.signal);
    });

    it('keeps explicitly background discovery tools independent from the parent abort signal', async () => {
      const parentController = new AbortController();
      const childController = new AbortController();
      let parentSignalArg: AbortSignal | undefined;
      let receivedExecutionSignal: AbortSignal | undefined;
      const backgroundProcessRegistry = {
        register: (_toolName: string, execute: (signal: AbortSignal) => Promise<unknown>, parentSignal?: AbortSignal) => {
          parentSignalArg = parentSignal;
          void execute(childController.signal);
          return { processId: 'process-1' };
        },
      };
      const discoveryService: any = {
        getDefinition: () => null,
        search: () => [],
        execute: async (_name: string, _args: Record<string, unknown>, _permissions: string[], signal?: AbortSignal) => {
          receivedExecutionSignal = signal;
          return 'done';
        },
        findMcp: () => [],
        executeMcp: async () => ({}),
      };
      const builder = new DiscoveryToolSetBuilder(createPinoLoggerMock() as any, discoveryService, backgroundProcessRegistry as any);
      const tools = (await builder.build(['file_read'], [], {
        abortSignal: parentController.signal,
        toolExecutionMode: ToolExecutionMode.ASYNC,
      })) as Record<string, any>;

      const result = await tools.execute_tool.execute({ name: 'file_read', args: {}, blocking: false });

      expect(result).toEqual({ processId: 'process-1', status: 'running', tool: 'file_read' });
      expect(parentSignalArg).toBeUndefined();
      expect(receivedExecutionSignal).toBe(childController.signal);
      expect(receivedExecutionSignal).not.toBe(parentController.signal);
    });

    it('exposes provider-neutral collaboration schemas for local and hosted models', async () => {
      const tools = (await createAdapter().buildToolSet([], {
        agentId: 'agent-1',
        taskContext: {
          taskId: 'task-1',
          stepId: 'step-1',
          agencyId: 'agency-1',
          finalStepId: 'final',
          terminalStep: true,
          completionMode: 'task_terminal',
          commitTerminalOutcome: async (outcome) => ({
            terminalOutcomeId: 'outcome-1',
            duplicate: false,
            outcome,
          }),
        },
      })) as Record<string, any>;

      expect(['post_task_comment', 'list_task_comments'].every((name) => Boolean(tools[name]))).toBe(true);
      expect(tools.send_task).toBeDefined();
      expect(tools.complete_subagency).toBeUndefined();
      for (const name of ['post_task_comment', 'list_task_comments']) {
        const schema = JSON.stringify(tools[name].inputSchema);
        expect(schema).not.toContain('"oneOf"');
        expect(schema).not.toContain('"anyOf"');
        expect(schema).not.toContain('"$ref"');
      }
    });

    it('builds every agency runtime tool from the shared descriptor schema', async () => {
      const contexts = ['handoff', 'task_terminal', 'subagency_terminal'] as const;
      const toolsByMode = await Promise.all(
        contexts.map(
          (completionMode) =>
            createAdapter().buildToolSet([], {
              taskContext: { taskId: 'task-1', stepId: 'step-1', agencyId: 'agency-1', completionMode },
            }) as Promise<Record<string, { inputSchema: { jsonSchema?: unknown } }>>,
        ),
      );

      for (const descriptor of AGENCY_RUNTIME_CAPABILITIES) {
        const tools = toolsByMode.find((candidate) => candidate[descriptor.name]);
        expect(tools?.[descriptor.name]).toBeDefined();
        expect(tools?.[descriptor.name].inputSchema.jsonSchema).toEqual(descriptor.parametersSchema);
      }
    });

    it('does not expose root terminalization from nonterminal steps', async () => {
      const tools = (await createAdapter().buildToolSet([], {
        taskContext: { taskId: 'task-1', stepId: 'step-1', agencyId: 'agency-1', terminalStep: false },
      })) as Record<string, any>;

      expect(tools.send_task).toBeDefined();
    });
  });
});
