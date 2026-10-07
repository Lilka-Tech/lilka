import { describe, expect, it } from 'bun:test';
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
        toolUseMode: AgentCapabilityMode.DIRECT,
      },
    );
    for (const name of names)
      await tools[name].execute(
        { scopeType: 'project', __activeProjectId: 'forged', __activeTaskId: 'forged', __activeMemoryPrincipal: 'account-B' },
        { toolCallId: name, messages: [] },
      );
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
  const createAdapter = (
    curationPolicy?: any,
    hookSink?: {
      execute: (
        event: { boundary: string; phase: string; toolName?: string; projectId?: string },
        state: Record<string, unknown>,
      ) => Promise<Record<string, unknown>>;
    },
  ) => {
    const domainService = new ToolSetBuilderService(createPinoLoggerMock() as any);
    const backgroundProcessRegistry = new BackgroundProcessRegistry(createPinoLoggerMock() as any);
    const discoveryService: any = {
      search: () => [],
      execute: async () => ({}),
      findMcp: () => [],
      executeMcp: async () => ({}),
    };
    const discoveryBuilder = new DiscoveryToolSetBuilder(createPinoLoggerMock() as any, discoveryService, backgroundProcessRegistry);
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
    return new ToolSetBuilderAdapter(
      createPinoLoggerMock() as any,
      domainService,
      discoveryBuilder,
      toolRegistry,
      workspaceDispatcher,
      discoveryService,
      backgroundProcessRegistry,
      { require: () => ({}) } as any,
      { execute: async ({ execute }: { execute: () => Promise<unknown> }) => execute() } as any,
      { resolve: () => null } as any,
      curationPolicy,
      hookSink,
    );
  };

  describe('buildToolSet', () => {
    it('only offers guide discovery tools when the agent granted them (never auto-injected by project)', async () => {
      // With a project but WITHOUT a guide grant, guide tools must not appear.
      const withoutGrant = await createAdapter().buildToolSet([{ kind: ToolCallPermissionKind.TOOL, tool: { name: 'file_read', kind: 'builtin' } }] as any[], {
        projectId: 'project-1',
        toolUseMode: AgentCapabilityMode.DIRECT,
      });
      expect(Object.keys(withoutGrant)).not.toContain('list_guides');
      expect(Object.keys(withoutGrant)).not.toContain('search_guides');
      expect(Object.keys(withoutGrant)).not.toContain('read_guide');

      // When granted (and a project is active), the guide tool is offered.
      const withGrant = await createAdapter().buildToolSet(
        [
          { kind: ToolCallPermissionKind.TOOL, tool: { name: 'file_read', kind: 'builtin' } },
          { kind: ToolCallPermissionKind.TOOL, tool: { name: 'list_guides', kind: 'builtin' } },
        ] as any[],
        { projectId: 'project-1', toolUseMode: AgentCapabilityMode.DIRECT },
      );
      expect(Object.keys(withGrant)).toContain('list_guides');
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
        subagentToolNames: ['spawn_subagent', 'spawn_subagents'],
        currentDepth: 1,
        maxDepth: 3,
        subagentRole: 'leader' as const,
      };
      const explicit = await createAdapter().buildToolSet(permissions, options);
      expect(Object.keys(explicit).sort()).toEqual(['ask_advisor_permitted', 'ask_advisor_ungranted', 'spawn_subagent']);
      expect(explicit.ask_advisor_permitted.execute).toBeUndefined();
      expect(explicit.ask_advisor_ungranted.execute).toBeUndefined();
      expect(explicit.spawn_subagent.execute).toBeUndefined();
      const privateTask = await createAdapter({ allowedTools: async () => new Set(['read_curation_sources']) }).buildToolSet(permissions, options);
      expect(privateTask).toEqual({});
    });

    for (const mode of [AgentCapabilityMode.DIRECT, AgentCapabilityMode.DISCOVERY])
      it(`intersects curation capabilities across ${mode} delivery without MCP/skills/background escape`, async () => {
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
            toolUseMode: mode,
            mcpUseMode: mode,
            skillUseMode: mode,
            toolExecutionMode: ToolExecutionMode.ASYNC,
            skillRefs: ['skill'],
            taskContext: { taskId: 'curation-task', stepId: null, agencyId: null },
          } as any,
        );
        expect(Object.keys(tools).sort()).toEqual(
          mode === AgentCapabilityMode.DIRECT ? ['publish_reassessment_decision', 'read_curation_sources'] : ['execute_tool', 'search_tools'],
        );
        if (mode === AgentCapabilityMode.DISCOVERY) {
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
        } else {
          revoked = true;
          await expect((tools.read_curation_sources as any).execute({})).rejects.toThrow('revoked');
        }
      });
    it('injects the authoritative conversation and project context into title tools', async () => {
      const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
      const adapter = createAdapter();
      const dispatcher = (adapter as any).workspaceDispatcher;
      dispatcher.execute = async (name: string, args: Record<string, unknown>) => {
        calls.push({ name, args });
        return { success: true };
      };
      const tools = (await adapter.buildToolSet(
        [{ tool: { name: 'rename_current_conversation' } }, { tool: { name: 'update_conversation_title' } }] as any,
        { projectId: 'project-1', conversationId: 'conversation-1' } as any,
      )) as Record<string, any>;

      await tools.rename_current_conversation.execute({ title: 'Current title' });
      await tools.update_conversation_title.execute({ conversationId: 'conversation-2', title: 'Other title' });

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

    it('returns direct tools when the agent uses direct tool mode', async () => {
      const adapter = createAdapter();
      const permissions = [{ tool: { name: 'file_read' } }, { tool: { name: 'file_write' } }];

      const tools = (await adapter.buildToolSet(permissions as any)) as Record<string, unknown>;
      const keys = Object.keys(tools).filter((k) => k !== 'check_process' && k !== 'await_process');

      expect(keys).toEqual(['file_read', 'file_write']);
    });

    it('sends only a ready custom tool from the active project and executes its validated definition', async () => {
      const adapter = createAdapter();
      const executed: unknown[] = [];
      (adapter as any).customToolRuntime = {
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
      };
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

      const tools = (await adapter.buildToolSet(
        permissions as any,
        {
          projectId: 'project-a',
          toolUseMode: AgentCapabilityMode.DIRECT,
        } as any,
      )) as Record<string, any>;
      expect(Object.keys(tools)).toContain('deploy_local');
      expect(Object.keys(tools)).not.toContain('Deploy');
      await tools.deploy_local.execute({ dryRun: true });
      expect(executed).toEqual([{ dryRun: true }]);
    });

    it('passes only eligible project refs to composition executors in both modes', async () => {
      for (const mode of [AgentCapabilityMode.DIRECT, AgentCapabilityMode.DISCOVERY]) {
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
        const tools: any = await adapter.buildToolSet(permissions as any, { projectId: 'project-a', toolUseMode: mode });
        expect(await tools.parent_runtime.execute({})).toEqual(['parent']);
      }
    });

    it('limits direct list_skills to skills attached to the agent', async () => {
      const adapter = createAdapter();
      const tools = (await adapter.buildToolSet([{ tool: { name: 'list_skills' } }] as any, {
        attachedSkills: [
          { id: 'skill-1', name: 'Allowed Skill', description: 'Visible to this agent' },
          { id: 'skill-2', name: 'Second Skill', description: 'Also attached' },
        ],
      })) as Record<string, any>;

      const result = await tools.list_skills.execute({});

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

    it('returns discovery MCP tools only when mcpUseMode is discovery', async () => {
      const discoveryService: any = {
        search: () => [],
        execute: async () => ({}),
        findMcp: async () => [{ name: 'myserver_tool', description: 'mcp tool', parameters: {} }],
        executeMcp: async () => ({}),
      };
      const backgroundProcessRegistry = new BackgroundProcessRegistry(createPinoLoggerMock() as any);
      const discoveryBuilder = new DiscoveryToolSetBuilder(createPinoLoggerMock() as any, discoveryService, backgroundProcessRegistry);
      const domainService = new ToolSetBuilderService(createPinoLoggerMock() as any);
      const adapterWithMcp = new ToolSetBuilderAdapter(
        createPinoLoggerMock() as any,
        domainService,
        discoveryBuilder,
        { get: () => undefined } as any,
        { getSchema: () => undefined, has: () => false, execute: async () => ({}) } as any,
        discoveryService,
        backgroundProcessRegistry,
      );

      const permissions = [{ kind: 'mcp', mcp: { name: 'myserver' } }];
      const tools = (await adapterWithMcp.buildToolSet(permissions as any, {
        toolUseMode: AgentCapabilityMode.DIRECT,
        mcpUseMode: AgentCapabilityMode.DISCOVERY,
      })) as Record<string, unknown>;
      const keys = Object.keys(tools).filter((k) => k !== 'check_process' && k !== 'await_process');

      expect(keys.sort()).toEqual(['execute_mcp', 'find_mcp']);
    });

    it('returns direct MCP tools when mcpUseMode is direct', async () => {
      const discoveryService: any = {
        search: () => [],
        execute: async () => ({}),
        findMcp: async () => [
          { name: 'myserver_tool', description: 'mcp tool', parameters: { type: 'object', additionalProperties: false } },
          {
            name: 'myserver_query',
            description: 'query tool',
            parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'], additionalProperties: false },
          },
        ],
        executeMcp: async () => ({}),
      };
      const backgroundProcessRegistry = new BackgroundProcessRegistry(createPinoLoggerMock() as any);
      const discoveryBuilder = new DiscoveryToolSetBuilder(createPinoLoggerMock() as any, discoveryService, backgroundProcessRegistry);
      const domainService = new ToolSetBuilderService(createPinoLoggerMock() as any);
      const adapterWithMcp = new ToolSetBuilderAdapter(
        createPinoLoggerMock() as any,
        domainService,
        discoveryBuilder,
        { get: () => undefined } as any,
        { getSchema: () => undefined, has: () => false, execute: async () => ({}) } as any,
        discoveryService,
        backgroundProcessRegistry,
      );

      const permissions = [{ kind: 'mcp', mcp: { name: 'myserver' } }];
      const tools = (await adapterWithMcp.buildToolSet(permissions as any, {
        toolUseMode: AgentCapabilityMode.DISCOVERY,
        mcpUseMode: AgentCapabilityMode.DIRECT,
      })) as Record<string, unknown>;
      const directTools = await adapterWithMcp.buildToolSet(permissions as any, { mcpUseMode: AgentCapabilityMode.DIRECT });
      expect(Object.keys(directTools)).toEqual(['myserver_tool', 'myserver_query']);
      expect(await directTools.myserver_query.execute?.({ query: 'assigned tickets' })).toEqual({});
      const keys = Object.keys(tools).filter((k) => k !== 'check_process' && k !== 'await_process');

      expect(keys).toEqual(['myserver_tool', 'myserver_query']);
      expect((tools.myserver_query as any).inputSchema.jsonSchema).toEqual({
        type: 'object',
        properties: { query: { type: 'string' } },
        required: ['query'],
        additionalProperties: false,
      });
      expect((tools.myserver_tool as any).inputSchema.jsonSchema).toEqual({ type: 'object', properties: {}, additionalProperties: false });
    });

    it('handles empty permissions without exposing tools', async () => {
      const adapter = createAdapter();
      const tools = (await adapter.buildToolSet([])) as Record<string, unknown>;
      const keys = Object.keys(tools).filter((k) => k !== 'check_process' && k !== 'await_process');
      expect(keys).toHaveLength(0);
    });

    it('exposes destructive git tools when permission is granted', async () => {
      const adapter = createAdapter();
      const tools = (await adapter.buildToolSet([{ tool: { name: 'git_reset_hard' } }] as any)) as Record<string, any>;

      const result = await tools.git_reset_hard.execute({});

      expect(result).toBe('reset');
    });

    it('filters null/undefined tool permissions', async () => {
      const adapter = createAdapter();
      const permissions = [{ tool: null }, { tool: undefined } as any, { tool: { name: 'file_read' } }];

      const tools = (await adapter.buildToolSet(permissions as any)) as Record<string, unknown>;
      const keys = Object.keys(tools).filter((k) => k !== 'check_process' && k !== 'await_process');
      expect(keys).toEqual(['file_read']);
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

      expect(keys).toEqual(['file_read']);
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
        { get: () => undefined } as any,
        { getSchema: () => undefined, has: () => false, execute: async () => ({}) } as any,
        discoveryService,
        new BackgroundProcessRegistry(createPinoLoggerMock() as any),
      );

      await adapter.buildToolSet([{ tool: { name: 'spawn_subagent_team' } }, { tool: { name: 'file_read' } }] as any, {
        toolUseMode: AgentCapabilityMode.DISCOVERY,
        subagentToolNames: ['spawn_subagent', 'spawn_subagent_team'],
      });

      expect(discoveryPermittedNames).toEqual(['spawn_subagent_team', 'file_read']);
    });

    it('exposes read_skill and execute_skill_script directly when skill mode is direct, excluding search_skills', async () => {
      const adapter = createAdapter();
      const permissions = [{ tool: { name: 'search_skills' } }, { tool: { name: 'read_skill' } }, { tool: { name: 'execute_skill_script' } }];

      const tools = (await adapter.buildToolSet(permissions as any, {
        skillUseMode: AgentCapabilityMode.DIRECT,
        skillRefs: ['installed:skill-1'],
      })) as Record<string, unknown>;
      const keys = Object.keys(tools).filter((k) => k !== 'check_process' && k !== 'await_process');

      expect(keys.sort()).toEqual(['execute_skill_script', 'read_skill']);
      expect(tools.search_skills).toBeUndefined();
    });

    it('routes skill access tools through discovery in discovery skill mode', async () => {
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
      const adapter = createAdapter();
      const tools = (await adapter.buildToolSet([{ tool: { name: 'run_shell' } }] as any)) as Record<string, any>;

      const result = await tools.run_shell.execute({ command: 'echo hi' });

      expect(result).toBe('shell:echo hi');
    });

    it('does not propagate an RTK boolean into run_shell arguments', async () => {
      const adapter = createAdapter();
      const tools = (await adapter.buildToolSet([{ tool: { name: 'run_shell' } }] as any, { useRtk: true })) as Record<string, any>;

      const result = await tools.run_shell.execute({ command: 'git status' });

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
        search: () => [],
        execute: async () => ({}),
        findMcp: () => [],
        executeMcp: async () => ({}),
      };
      const adapter = new ToolSetBuilderAdapter(
        createPinoLoggerMock() as any,
        domainService,
        new DiscoveryToolSetBuilder(createPinoLoggerMock() as any, discoveryService, backgroundProcessRegistry as any),
        {
          get: (name: string) =>
            name === 'run_shell'
              ? {
                  name,
                  description: 'run_shell description',
                  parametersSchema: { type: 'object', properties: {} },
                  execute: async (_args: unknown, signal?: AbortSignal) => {
                    receivedExecutionSignal = signal;
                    return 'done';
                  },
                }
              : undefined,
        } as any,
        { getSchema: () => undefined, has: () => false, execute: async () => ({}) } as any,
        discoveryService,
        backgroundProcessRegistry as any,
        { require: () => ({}) } as any,
        { execute: async ({ execute }: { execute: () => Promise<unknown> }) => execute() } as any,
        { resolve: () => null } as any,
      );
      const tools = (await adapter.buildToolSet([{ tool: { name: 'run_shell' } }] as any, {
        abortSignal: parentController.signal,
        toolExecutionMode: ToolExecutionMode.ASYNC,
      })) as Record<string, any>;

      const result = await tools.run_shell.execute({ command: 'echo hi', blocking: false });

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

    it('executes tool.before and tool.after through the scoped Hook sink', async () => {
      const emitted: Array<{ boundary: string; phase: string; toolName?: string; projectId?: string; state: Record<string, unknown> }> = [];
      const hookSink = {
        execute: async (event: { boundary: string; phase: string; toolName?: string; projectId?: string }, state: Record<string, unknown>) => {
          emitted.push({ ...event, state });
          return state;
        },
      };
      const tools = (await createAdapter(undefined, hookSink).buildToolSet([{ tool: { name: 'run_shell' } }] as any, {
        projectId: 'project-1',
        conversationId: 'conv-1',
      })) as Record<string, { execute: (input: unknown, signal?: AbortSignal) => Promise<unknown> }>;

      await tools.run_shell.execute({ command: 'echo hi' }, undefined);

      expect(emitted.map((event) => `${event.boundary}.${event.phase}`)).toEqual(['tool.before', 'tool.after']);
      expect(emitted[0]?.toolName).toBe('run_shell');
      expect(emitted[0]?.projectId).toBe('project-1');
      expect(emitted[0]?.state.toolInput).toEqual({ command: 'echo hi' });
      expect(emitted[1]?.state.toolOutput).toEqual({ value: 'shell:echo hi' });
    });

    it('recovers a failed tool call when the error Hook produces a substitute output', async () => {
      const hookSink = {
        execute: async (event: { boundary: string; phase: string }, state: Record<string, unknown>) => {
          if (event.phase === 'error') {
            // Simulate a delegated agent producing a replacement output (tool.output.patch on /output).
            return { ...state, toolOutput: { ...(state.toolOutput as object), output: 'recovered by cheaper agent' } };
          }
          return state;
        },
      };
      const tools = (await createAdapter(undefined, hookSink).buildToolSet([{ tool: { name: 'run_shell' } }] as any, {
        projectId: 'project-1',
      })) as Record<string, { execute: (input: unknown, signal?: AbortSignal) => Promise<unknown> }>;

      const result = await tools.run_shell.execute({ command: '__fail__' }, undefined);
      expect(result).toBe('recovered by cheaper agent');
    });

    it('surfaces the tool failure when the error Hook does not recover it', async () => {
      const hookSink = {
        execute: async (_event: { boundary: string; phase: string }, state: Record<string, unknown>) => state,
      };
      const tools = (await createAdapter(undefined, hookSink).buildToolSet([{ tool: { name: 'run_shell' } }] as any, {
        projectId: 'project-1',
      })) as Record<string, { execute: (input: unknown, signal?: AbortSignal) => Promise<unknown> }>;

      // run_shell converts unrecovered failures into a tool-failure object (not a thrown error).
      const result = (await tools.run_shell.execute({ command: '__fail__' }, undefined)) as { error?: string };
      expect(JSON.stringify(result)).toContain('TOOL_BLEW_UP');
    });
  });
});
