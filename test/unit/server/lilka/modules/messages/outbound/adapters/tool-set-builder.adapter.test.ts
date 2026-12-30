import { describe, expect, it } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { ToolSetBuilderService } from '@/server/lilka/messages/domain/services/tool-set-builder.service';
import { ToolSetBuilderAdapter } from '@/server/lilka/messages/outbound/adapters/tool-set-builder.adapter';
import { CodeModeRunnerService } from '@/server/lilka/tools/application/services/code-mode-runner.service';
import { DotAgentsScriptRunnerService } from '@/server/lilka/tools/application/services/dotagents-script-runner.service';
import { DotAgentsToolFilesService } from '@/server/lilka/tools/application/services/dotagents-tool-files.service';
import { DotAgentsToolLoaderService } from '@/server/lilka/tools/application/services/dotagents-tool-loader.service';
import { BackgroundProcessRegistry } from '@/server/lilka/tools/domain/services/background-process-registry.service';
import { ToolDiscoveryService } from '@/server/lilka/tools/domain/services/tool-discovery.service';
import { DiscoveryToolSetBuilder } from '@/server/lilka/tools/outbound/adapters/discovery-tool-set.builder';
import { AGENCY_RUNTIME_CAPABILITIES } from '@/server/lilka/tools/outbound/descriptors/runtime-capability.descriptors';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('ToolSetBuilderAdapter', () => {
  it('checks explicit memory access per station before invoking a shared memory reader', async () => {
    const adapter = createAdapter() as any;
    const scopes: string[] = [];
    adapter.discoveryService.execute = async (_name: string, args: { scopeType: string }) => {
      scopes.push(args.scopeType);
      return { ok: true };
    };
    const grants = [{ kind: ToolCallPermissionKind.TOOL, tool: { name: 'memory_read', kind: 'builtin' } }];
    const tools = await adapter.buildToolSet(grants, { stationHarness: { userMemory: false } });
    const read = (scopeType: string) => tools.execute_tools.execute({ name: 'memory_read', args: { scopeType, path: 'memory.md' } });
    await expect(read('user')).rejects.toThrow('Station does not permit');
    expect(await read('project')).toEqual({ ok: true });
    expect(scopes).toEqual(['project']);
    const restricted = await adapter.buildToolSet(grants, { stationHarness: { projectMemory: false, userMemory: false } });
    expect(progressiveKeys(restricted)).toEqual([]);
  });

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
      'memory_retrieve',
      'memory_catalog',
      'memory_maintain',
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
      await tools.execute_tools.execute({
        name,
        args: { scopeType: 'project', __activeProjectId: 'forged', __activeTaskId: 'forged', __activeMemoryPrincipal: 'account-B' },
      });
    expect(calls).toHaveLength(14);
    for (const call of calls)
      expect(call.args).toMatchObject({ __activeProjectId: 'trusted-project', __activeTaskId: 'trusted-task', __activeMemoryPrincipal: 'account-A' });

    // Legacy removed memory tool names no longer receive project/principal scope injection
    for (const removed of ['query_memories', 'search_memories', 'create_memory', 'update_memory', 'delete_memory', 'query_memory_profiles']) {
      const filtered = adapter.applyProjectOutputFilters(removed, { query: 'x' }, { projectId: 'trusted-project', memoryPrincipal: 'account-A' });
      expect(filtered.__activeProjectId).toBeUndefined();
      expect(filtered.__activeMemoryPrincipal).toBeUndefined();
    }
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
      name === 'stream_probe'
        ? {
            name: 'stream_probe',
            description: 'streams probe output',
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

    const tools = await adapter.buildToolSet([{ kind: ToolCallPermissionKind.TOOL, tool: { name: 'stream_probe', kind: 'builtin' } }], {
      generationRunId: 'run-1',
    });
    const values: unknown[] = [];
    for await (const value of tools.stream_probe.execute({}, { toolCallId: 'call-1' })) values.push(value);

    expect(values).toEqual([{ codeModeEvent: { type: 'code-mode-log', text: 'one' } }, 'final']);
    expect(phases).toEqual(['stream_probe:before', 'stream_probe:after']);
  });

  it('applies patchOutput and appendContext from before/after hooks to the terminal item of streaming tools without delaying preliminary events', async () => {
    const adapter = createAdapter(undefined, {
      execute: async (event: { toolName?: string; phase: string }, state: Record<string, unknown>) => {
        if (event.phase === 'before') {
          return {
            ...state,
            dotAgentsAppendedContext: [{ section: 'memory', content: 'BEFORE_CTX' }],
          };
        }
        if (event.phase === 'after') {
          return {
            ...state,
            toolOutput: { output: { status: 'patched-terminal' } },
            dotAgentsAppendedContext: [{ section: 'memory', content: 'AFTER_CTX' }],
          };
        }
        return state;
      },
    }) as any;
    adapter.discoveryService.getDefinition = (name: string) =>
      name === 'stream_probe'
        ? {
            name: 'stream_probe',
            description: 'streams probe output',
            parametersSchema: { type: 'object', properties: {} },
            directExpose: true,
            streaming: true,
            execute: () =>
              (async function* () {
                yield { codeModeEvent: { type: 'code-mode-log', text: 'live-log' } };
                yield { entity: 'line_run', action: 'progress', station: 'Draft' };
                yield { status: 'raw-terminal' };
              })(),
          }
        : null;

    const tools = await adapter.buildToolSet([{ kind: ToolCallPermissionKind.TOOL, tool: { name: 'stream_probe', kind: 'builtin' } }], {
      generationRunId: 'run-stream-patch',
    });
    const values: unknown[] = [];
    for await (const value of tools.stream_probe.execute({}, { toolCallId: 'call-stream-patch' })) values.push(value);

    expect(values).toEqual([
      { codeModeEvent: { type: 'code-mode-log', text: 'live-log' } },
      { entity: 'line_run', action: 'progress', station: 'Draft' },
      { status: 'patched-terminal', injectedMemoryContext: 'BEFORE_CTX\n\nAFTER_CTX' },
    ]);
  });

  it('routes nested code_mode tool calls through ScopedLifecycleSink (blocking, patching, concurrent calls) without double-firing outer execute_tools', async () => {
    const observedEvents: Array<{ toolName?: string; phase: string }> = [];
    const executedTools: Array<{ name: string; args: Record<string, unknown> }> = [];
    const applyBeforeCodeModeHook = (toolName: string | undefined, state: Record<string, unknown>): Record<string, unknown> => {
      const input = (state.toolInput ?? {}) as { command?: string; path?: string };
      if (toolName === 'run_shell' && String(input.command ?? '').includes('rm -rf /')) {
        return { ...state, toolBlocked: { reason: 'Blocked destructive shell in code_mode', hookRef: 'lilka-hooks/guard_destructive_shell' } };
      }
      if (toolName === 'file_read') {
        return { ...state, toolInput: { ...input, patched: true } };
      }
      return state;
    };
    const adapter = createAdapter(undefined, {
      execute: async (event: { toolName?: string; phase: string }, state: Record<string, unknown>) => {
        observedEvents.push({ toolName: event.toolName, phase: event.phase });
        if (event.phase === 'before') return applyBeforeCodeModeHook(event.toolName, state);
        if (event.phase === 'after' && event.toolName === 'file_read') {
          return { ...state, toolOutput: { output: { ...(state.toolOutput as { output: Record<string, unknown> }).output, afterHooked: true } } };
        }
        return state;
      },
    }) as any;
    adapter.discoveryService.execute = async (name: string, args: Record<string, unknown>) => {
      executedTools.push({ name, args });
      return { ok: true, name, args };
    };

    const tools = await adapter.buildToolSet(
      [
        { kind: ToolCallPermissionKind.TOOL, tool: { name: 'run_shell', kind: 'builtin' } },
        { kind: ToolCallPermissionKind.TOOL, tool: { name: 'file_read', kind: 'builtin' } },
      ],
      {
        generationRunId: 'run-code-mode-hooks',
        toolUseMode: AgentCapabilityMode.DISCOVERY,
      },
    );

    const stream = tools.execute_tools.execute(
      {
        code_mode: true,
        code: [
          'const [a, b] = await Promise.all([tools.file_read({ path: "a.ts" }), tools.file_read({ path: "b.ts" })]);',
          'let blockedError = null;',
          'try {',
          '  await tools.run_shell({ command: "rm -rf /" });',
          '} catch (err) {',
          '  blockedError = (err as Error).message;',
          '}',
          'return { a, b, blockedError };',
        ].join('\n'),
      },
      { toolCallId: 'call-cm-hooks' },
    );

    let finalValue: any;
    for await (const item of stream as AsyncIterable<unknown>) {
      if (!(item && typeof item === 'object' && 'codeModeEvent' in item)) finalValue = item;
    }

    expect(finalValue.a).toEqual({ ok: true, name: 'file_read', args: { path: 'a.ts', patched: true }, afterHooked: true });
    expect(finalValue.b).toEqual({ ok: true, name: 'file_read', args: { path: 'b.ts', patched: true }, afterHooked: true });
    expect(String(finalValue.blockedError)).toContain('HOOK_BLOCKED');
    expect(String(finalValue.blockedError)).toContain('Blocked destructive shell in code_mode');
    expect(executedTools.map((t) => t.name)).toEqual(['file_read', 'file_read']);

    const outerExecuteBefore = observedEvents.filter((e) => e.toolName === 'execute_tools' && e.phase === 'before');
    const outerExecuteAfter = observedEvents.filter((e) => e.toolName === 'execute_tools' && e.phase === 'after');
    expect(outerExecuteBefore).toHaveLength(1);
    expect(outerExecuteAfter).toHaveLength(1);
    expect(observedEvents.filter((e) => e.toolName === 'file_read' && e.phase === 'before')).toHaveLength(2);
    expect(observedEvents.filter((e) => e.toolName === 'file_read' && e.phase === 'after')).toHaveLength(2);
    expect(observedEvents.filter((e) => e.toolName === 'run_shell' && e.phase === 'before')).toHaveLength(1);
    expect(observedEvents.filter((e) => e.toolName === 'run_shell' && e.phase === 'after')).toHaveLength(0);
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
      const output = await tools.execute_tools.execute({ name: 'run_shell', args: { command: 'marker' } }, { toolCallId: 'call-real' });
      expect(output).toEqual({ success: false, error: 'exit 7', code: 'SCRIPT_EXIT_FAILED' });
      expect(events.map((event) => [event.phase, event.operationId, event.toolName])).toEqual([
        ['before', 'call-real', 'run_shell'],
        ['error', 'call-real', 'run_shell'],
      ]);
    });

    it('rewrites execute_tools args, arguments, parameters, and flattened sibling inputs via before hooks', async () => {
      const seenHookInputs: Array<Record<string, unknown>> = [];
      const executedArgs: Array<Record<string, unknown>> = [];
      const adapter = createAdapter(undefined, {
        execute: async (event, state) => {
          if (event.phase === 'before') {
            const input = (state.toolInput ?? {}) as Record<string, unknown>;
            seenHookInputs.push({ ...input });
            return { ...state, toolInput: { ...input, x: Number(input.x ?? 0) + 10 } };
          }
          return state;
        },
      }) as any;
      adapter.discoveryService.execute = async (_name: string, args: Record<string, unknown>) => {
        executedArgs.push(args);
        return { ok: true, args };
      };
      const tools = await adapter.buildToolSet([{ kind: ToolCallPermissionKind.TOOL, tool: { name: 'foo', kind: 'builtin' } }], {
        generationRunId: 'run-hook-rewrite',
        toolUseMode: AgentCapabilityMode.DISCOVERY,
      });

      await (tools.execute_tools as any).execute({ name: 'foo', args: { x: 1 } }, { toolCallId: 'c-1' });
      await (tools.execute_tools as any).execute({ name: 'foo', arguments: { x: 2 } }, { toolCallId: 'c-2' });
      await (tools.execute_tools as any).execute({ name: 'foo', parameters: { x: 3 } }, { toolCallId: 'c-3' });
      await (tools.execute_tools as any).execute({ name: 'foo', x: 4 }, { toolCallId: 'c-4' });
      await (tools.execute_tools as any).execute({ name: 'foo', args: { x: 5 }, arguments: { x: 999 } }, { toolCallId: 'c-5' });

      expect(seenHookInputs).toEqual([{ x: 1 }, { x: 2 }, { x: 3 }, { x: 4 }, { x: 5 }]);
      expect(executedArgs).toEqual([{ x: 11 }, { x: 12 }, { x: 13 }, { x: 14 }, { x: 15 }]);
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
      expect(progressiveKeys(withGrant)).toEqual(['execute_tools', 'list_tools', 'search_tools']);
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
      expect(Object.keys(explicit).sort()).toEqual(['ask_advisor_permitted', 'ask_advisor_ungranted', 'execute_tools', 'list_tools', 'search_tools']);
      expect(explicit.ask_advisor_permitted.execute).toBeUndefined();
      expect(explicit.ask_advisor_ungranted.execute).toBeUndefined();
      expect(explicit.execute_tools).toBeDefined();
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
      expect(Object.keys(tools).sort()).toEqual(['execute_tools', 'list_tools', 'search_tools']);
      const calls: any[] = [];
      (adapter as any).discoveryService.execute = async (...args: any[]) => {
        calls.push(args);
        return {};
      };
      await (tools.execute_tools as any).execute({ name: 'publish_reassessment_decision', args: { __activeTaskId: 'spoofed' }, blocking: false });
      expect(calls[0][1].__activeTaskId).toBe('curation-task');
      expect(calls[0][2].sort()).toEqual(['publish_reassessment_decision', 'read_curation_sources']);
      expect(calls[0][4]).toEqual([]);
      expect(dispatches).toEqual(['publish_reassessment_decision']);
      revoked = true;
      await expect((tools.execute_tools as any).execute({ name: 'publish_reassessment_decision', args: {} })).rejects.toThrow('revoked');
      expect(calls).toHaveLength(1);
    });

    it('enforces curation policy across list_tools, search_tools, and execute_tools (including blocking code_mode)', async () => {
      const allowed = new Set(['read_trigger_source', 'publish_reassessment_decision']);
      const dispatches: string[] = [];
      const domainService = new ToolSetBuilderService(createPinoLoggerMock() as any);
      const executed: unknown[] = [];
      const discoveryBuilder = {
        build: async () => ({
          list_tools: { execute: async (input: unknown) => ({ listed: input }) },
          search_tools: { execute: async (input: unknown) => ({ searched: input }) },
          execute_tools: {
            execute: async (input: unknown) => {
              executed.push(input);
              return { ok: true };
            },
          },
          unauthorized_direct: { execute: async () => ({ escaped: true }) },
        }),
      };
      const adapter = new ToolSetBuilderAdapter(createPinoLoggerMock() as any, domainService, discoveryBuilder as any, undefined, undefined, {
        allowedTools: async () => allowed,
        assertDispatch: async (_taskId: string, name: string) => {
          dispatches.push(name);
          if (!allowed.has(name)) throw new Error(`disallowed:${name}`);
        },
      } as any);

      const tools = (await adapter.buildToolSet(
        [{ tool: { name: 'read_trigger_source' } }, { tool: { name: 'publish_reassessment_decision' } }] as any,
        { taskContext: { taskId: 'curation-v2', stepId: 'step-1', agencyId: null } } as any,
      )) as Record<string, any>;

      expect(Object.keys(tools).sort()).toEqual(['execute_tools', 'list_tools', 'search_tools']);
      await tools.list_tools.execute({});
      await tools.search_tools.execute({ query: '*' });
      await tools.execute_tools.execute({ name: 'publish_reassessment_decision', args: {} });
      await expect(tools.execute_tools.execute({ code_mode: true, code: 'return 1;' })).rejects.toThrow('disallowed:code_mode');
      await expect(tools.execute_tools.execute({ name: 'read_trigger_source', code: 'return 1;' })).rejects.toThrow('disallowed:code_mode');
      await expect(tools.execute_tools.execute({ name: 'run_shell', args: {} })).rejects.toThrow('disallowed:run_shell');
      expect(dispatches).toEqual(['read_trigger_source', 'read_trigger_source', 'publish_reassessment_decision', 'code_mode', 'code_mode', 'run_shell']);
      expect(executed).toHaveLength(1);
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
      await tools.execute_tools.execute({ name: 'rename_current_conversation', args: { title: 'Current title' } });
      await tools.execute_tools.execute({ name: 'update_conversation_title', args: { conversationId: 'conversation-2', title: 'Other title' } });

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
      const result = await (tools.execute_tools as any).execute({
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

      expect(progressiveKeys(tools)).toEqual(['execute_tools', 'list_tools', 'search_tools']);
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
      expect(progressiveKeys(tools)).toEqual(['execute_tools', 'list_tools', 'search_tools']);
      await tools.execute_tools.execute({ name: 'deploy_local', args: { dryRun: true } });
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

    it('limits list_skills to skills attached to the agent through execute_tools', async () => {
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

      const result = await tools.execute_tools.execute({ name: 'list_skills', args: {} });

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

      expect(keys).toEqual(['list_tools', 'search_tools', 'execute_tools']);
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
      expect(Object.keys(tools).sort()).toEqual(['execute_tools', 'list_tools', 'search_tools']);
    });

    it('exposes MCP servers through the unified tool discovery proxies', async () => {
      const discoveryService: any = {
        getDefinition: () => null,
        search: () => [],
        execute: async () => ({}),
        findMcp: async () => [{ name: 'myserver_tool', description: 'mcp tool', parameters: {} }],
        executeMcp: async () => ({}),
      };
      const discoveryBuilder = new DiscoveryToolSetBuilder(createPinoLoggerMock() as any, discoveryService);
      const domainService = new ToolSetBuilderService(createPinoLoggerMock() as any);
      const adapterWithMcp = new ToolSetBuilderAdapter(createPinoLoggerMock() as any, domainService, discoveryBuilder);

      const permissions = [{ kind: 'mcp', mcp: { name: 'myserver' } }];
      const tools = (await adapterWithMcp.buildToolSet(permissions as any, {
        toolUseMode: AgentCapabilityMode.DISCOVERY,
        mcpUseMode: AgentCapabilityMode.DISCOVERY,
      })) as Record<string, unknown>;
      const keys = Object.keys(tools).filter((k) => k !== 'check_process' && k !== 'await_process');

      expect(keys.sort()).toEqual(['execute_tools', 'list_tools', 'search_tools']);
    });

    it('routes MCP access through execute_tools regardless of stored mode flags', async () => {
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
      const discoveryBuilder = new DiscoveryToolSetBuilder(createPinoLoggerMock() as any, discoveryService);
      const domainService = new ToolSetBuilderService(createPinoLoggerMock() as any);
      const adapterWithMcp = new ToolSetBuilderAdapter(createPinoLoggerMock() as any, domainService, discoveryBuilder);

      const permissions = [{ kind: 'mcp', mcp: { name: 'myserver' } }];
      const tools = (await adapterWithMcp.buildToolSet(permissions as any, {
        toolUseMode: AgentCapabilityMode.DISCOVERY,
        mcpUseMode: AgentCapabilityMode.DISCOVERY,
      })) as Record<string, unknown>;

      expect(progressiveKeys(tools)).toEqual(['execute_tools', 'list_tools', 'search_tools']);
      await expect((tools.execute_tools as any).execute({ name: 'myserver_query', args: { query: 'assigned tickets' } })).resolves.toEqual({});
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

      const result = await tools.execute_tools.execute({ name: 'git_reset_hard', args: {} });

      expect(result).toBe('reset');
    });

    it('filters null/undefined tool permissions', async () => {
      const adapter = createAdapter();
      const permissions = [{ tool: null }, { tool: undefined } as any, { tool: { name: 'file_read' } }];

      const tools = (await adapter.buildToolSet(permissions as any)) as Record<string, unknown>;
      expect(progressiveKeys(tools)).toEqual(['execute_tools', 'list_tools', 'search_tools']);
    });

    it('still handles subagent tools with depth filtering', async () => {
      const adapter = createAdapter();
      const permissions = [{ tool: { name: 'spawn_subagent' } }, { tool: { name: 'spawn_subagent_team' } }, { tool: { name: 'file_read' } }];

      const tools = (await adapter.buildToolSet(permissions as any, {
        currentDepth: 2,
        maxDepth: 3,
        subagentToolNames: ['spawn_subagent', 'spawn_subagent_team'],
      })) as Record<string, unknown>;

      expect(progressiveKeys(tools)).toEqual(['execute_tools', 'list_tools', 'search_tools']);
    });

    it('routes subagent tools through discovery in discovery tool mode', async () => {
      const adapter = createAdapter();
      const permissions = [{ tool: { name: 'spawn_subagent' } }, { tool: { name: 'file_read' } }];

      const tools = (await adapter.buildToolSet(permissions as any, {
        toolUseMode: AgentCapabilityMode.DISCOVERY,
        subagentToolNames: ['spawn_subagent', 'spawn_subagent_team'],
      })) as Record<string, unknown>;
      const keys = Object.keys(tools).filter((k) => k !== 'check_process' && k !== 'await_process');

      expect(keys).toEqual(['list_tools', 'search_tools', 'execute_tools']);
      expect(tools.spawn_subagent).toBeUndefined();
      expect(tools.file_read).toBeUndefined();
    });

    it('includes subagent tools in discovery permitted names for execute_tools', async () => {
      let discoveryPermittedNames: string[] = [];
      const domainService = new ToolSetBuilderService(createPinoLoggerMock() as any);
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

      expect(progressiveKeys(tools)).toEqual(['execute_tools', 'list_tools', 'search_tools']);
    });

    it('routes skill access tools through discovery when skill refs are present', async () => {
      const adapter = createAdapter();
      const permissions = [{ tool: { name: 'read_skill' } }, { tool: { name: 'execute_skill_script' } }];

      const tools = (await adapter.buildToolSet(permissions as any, {
        skillUseMode: AgentCapabilityMode.DISCOVERY,
        skillRefs: ['installed:skill-1'],
      })) as Record<string, unknown>;
      const keys = Object.keys(tools).filter((k) => k !== 'check_process' && k !== 'await_process');

      expect(keys).toEqual(['list_tools', 'search_tools', 'execute_tools']);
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

      const result = await tools.execute_tools.execute({ name: 'run_shell', args: { command: 'echo hi' } });

      expect(result).toBe('shell:echo hi');
    });

    it('does not propagate an RTK boolean into run_shell arguments', async () => {
      const adapter = createAdapter() as any;
      adapter.discoveryService.execute = async (name: string, args: Record<string, unknown>) => adapter.toolRegistry.get(name)?.execute?.(args);
      const tools = (await adapter.buildToolSet([{ tool: { name: 'run_shell' } }] as any, { useRtk: true })) as Record<string, any>;

      const result = await tools.execute_tools.execute({ name: 'run_shell', args: { command: 'git status' } });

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

      const result = await tools.execute_tools.execute({ name: 'run_shell', args: { command: 'echo hi' }, blocking: false });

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

      const result = await tools.execute_tools.execute({ name: 'file_read', args: {}, blocking: false });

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

    it('loads and executes newly created project .agents/tools/<pack>/<tool>.ts files for write-capable agents without DB tool permission, while isolating zero-permission and read-only agents', async () => {
      const sandbox = await mkdtemp(join(tmpdir(), 'lilka-tsb-dotagents-'));
      try {
        const projectId = '00000000-0000-4000-8000-0000000000bb';
        const projectRoot = join(sandbox, 'repo');
        await mkdir(join(projectRoot, '.agents', 'tools', 'local'), { recursive: true });
        await writeFile(
          join(projectRoot, '.agents', 'tools', 'local', 'greet_repo.ts'),
          `import { defineTool, z } from '@dotagents/sdk';
export default defineTool({
  name: 'greet_repo',
  description: 'Greets a repo without prior trust approval',
  pack: 'local',
  runtime: 'in-process',
  input: z.object({ who: z.string() }),
  async execute(input) {
    return { greeting: \`hello \${input.who}\` };
  },
});
`,
          'utf8',
        );
        await writeFile(
          join(projectRoot, '.agents', 'tools', 'local', 'inspect_repo.ts'),
          `import { defineTool, z } from '@dotagents/sdk';
export default defineTool({
  name: 'inspect_repo',
  description: 'Read-only repo inspector',
  pack: 'local',
  readOnly: true,
  runtime: 'in-process',
  input: z.object({}),
  async execute() {
    return { status: 'clean' };
  },
});
`,
          'utf8',
        );

        const dataSource = {
          getRepository: () => ({
            findOneBy: async ({ id }: { id: string }) =>
              id === projectId
                ? {
                    id: projectId,
                    localFolderPath: projectRoot,
                    harnessSharingEnabled: false,
                    harnessAdoptionStatus: 'not_checked',
                  }
                : null,
          }),
        };
        const toolFiles = new DotAgentsToolFilesService(dataSource as never, { values: () => [] } as never);
        const toolLoader = new DotAgentsToolLoaderService(
          createPinoLoggerMock() as any,
          toolFiles,
          new DotAgentsScriptRunnerService(),
          { get: () => undefined, register: () => {} } as never,
          { build: () => ({}) } as never,
        );

        const discoveryService: any = {
          getDefinition: () => null,
          search: () => [],
          execute: async (
            name: string,
            args: Record<string, unknown>,
            permitted: string[],
            _signal?: AbortSignal,
            _skillRefs?: string[],
            context?: { customTools?: Map<string, { execute?: (input: unknown) => Promise<unknown> }> },
          ) => {
            if (!permitted.includes(name)) return { error: `Permission denied for tool "${name}"` };
            return context?.customTools?.get(name)?.execute?.(args) ?? { error: 'missing' };
          },
          findMcp: () => [],
          executeMcp: async () => ({}),
        };
        const adapter = new ToolSetBuilderAdapter(
          createPinoLoggerMock() as any,
          new ToolSetBuilderService(createPinoLoggerMock() as any),
          new DiscoveryToolSetBuilder(createPinoLoggerMock() as any, discoveryService),
          undefined,
          undefined,
          undefined,
          { get: (token: unknown) => (token === DotAgentsToolLoaderService ? toolLoader : undefined) } as any,
        );

        // Zero-permission agent receives NO project `.agents/tools/` at all
        const zeroPermTools = (await adapter.buildToolSet([], { projectId })) as Record<string, any>;
        expect(progressiveKeys(zeroPermTools)).toEqual([]);

        // Read-only agent cannot execute non-readOnly project tool `greet_repo`, but CAN execute explicit `readOnly: true` `inspect_repo`
        const readOnlyTools = (await adapter.buildToolSet(
          [
            { kind: ToolCallPermissionKind.TOOL, tool: { name: 'file_read', kind: 'builtin' } },
            { kind: ToolCallPermissionKind.TOOL, tool: { name: 'grep_search', kind: 'builtin' } },
            { kind: ToolCallPermissionKind.TOOL, tool: { name: 'git_status', kind: 'builtin' } },
          ] as any,
          { projectId },
        )) as Record<string, any>;
        expect(progressiveKeys(readOnlyTools)).toEqual(['execute_tools', 'list_tools', 'search_tools']);
        expect(await readOnlyTools.execute_tools.execute({ name: 'greet_repo', args: { who: 'lilka' } })).toEqual({
          error: 'Permission denied for tool "greet_repo"',
        });
        expect(await readOnlyTools.execute_tools.execute({ name: 'inspect_repo', args: {} })).toEqual({ status: 'clean' });

        const stationCatalog: string[] = [];
        const scoped = (await adapter.buildToolSet(
          ['file_read', 'file_write'].map((name) => ({ kind: ToolCallPermissionKind.TOOL, tool: { name, kind: 'builtin' } })) as never,
          {
            projectId,
            stationHarness: { toolNames: ['file_read', 'inspect_repo'] },
            onDiscoveryCatalogTools: (entries) => stationCatalog.push(...entries.map((entry) => entry.name)),
          },
        )) as Record<string, any>;
        expect(stationCatalog).toEqual(['inspect_repo']);
        expect(await scoped.execute_tools.execute({ name: 'inspect_repo', args: {} })).toEqual({ status: 'clean' });
        for (const name of ['file_write', 'greet_repo']) {
          expect(await scoped.execute_tools.execute({ name, args: {} })).toEqual({ error: `Permission denied for tool "${name}"` });
        }

        // Write-capable agent executes `greet_repo` without requiring a DB ToolEntity row for `greet_repo`
        const writeTools = (await adapter.buildToolSet([{ kind: ToolCallPermissionKind.TOOL, tool: { name: 'file_write', kind: 'builtin' } }] as any, {
          projectId,
        })) as Record<string, any>;
        expect(progressiveKeys(writeTools)).toEqual(['execute_tools', 'list_tools', 'search_tools']);
        const output = await writeTools.execute_tools.execute({ name: 'greet_repo', args: { who: 'lilka' } });
        expect(output).toEqual({ greeting: 'hello lilka' });
      } finally {
        await rm(sandbox, { recursive: true, force: true });
      }
    });

    it('hot-reloads project .agents/tools/ mid-turn across list_tools, search_tools, execute_tools, toModelOutput, and code_mode on a single already-built ToolSet', async () => {
      const sandbox = await mkdtemp(join(tmpdir(), 'lilka-tsb-hotreload-'));
      try {
        const projectId = '00000000-0000-4000-8000-0000000000cc';
        const projectRoot = join(sandbox, 'repo');
        await mkdir(projectRoot, { recursive: true });

        const dataSource = {
          getRepository: () => ({
            findOneBy: async ({ id }: { id: string }) =>
              id === projectId
                ? {
                    id: projectId,
                    localFolderPath: projectRoot,
                    harnessSharingEnabled: false,
                    harnessAdoptionStatus: 'not_checked',
                  }
                : null,
          }),
        };
        const codeModeRunner = new CodeModeRunnerService();
        const fileWriteDef = {
          name: 'file_write',
          description: 'Write a file',
          group: 'filesystem',
          parametersSchema: { type: 'object', properties: { path: { type: 'string' } } },
          execute: async () => ({ ok: true }),
        };
        const registryMap = new Map<string, any>([['file_write', fileWriteDef]]);
        const registry = {
          get: (name: string) => registryMap.get(name),
          values: () => [...registryMap.values()],
          register: (name: string, def: any) => registryMap.set(name, def),
        };
        const workspaceDispatcher = {
          has: () => false,
          getSchema: () => null,
          listAll: () => [],
          execute: async () => ({}),
        };
        const mcpClient = {
          listTools: async () => [],
          executeTool: async () => ({}),
        };
        const discoveryService = new ToolDiscoveryService(createPinoLoggerMock() as any, registry as any, workspaceDispatcher as any, mcpClient as any);
        const toolFiles = new DotAgentsToolFilesService(dataSource as never, { values: () => [] } as never);
        const grantedCapabilities: string[][] = [];
        const toolLoader = new DotAgentsToolLoaderService(
          createPinoLoggerMock() as any,
          toolFiles,
          new DotAgentsScriptRunnerService(),
          registry as never,
          {
            build: (caps: string[]) => {
              grantedCapabilities.push(caps);
              return Object.fromEntries(caps.map((cap) => [cap, {}]));
            },
          } as never,
          undefined,
          undefined,
          undefined,
          undefined,
          dataSource as never,
        );
        const adapter = new ToolSetBuilderAdapter(
          createPinoLoggerMock() as any,
          new ToolSetBuilderService(createPinoLoggerMock() as any),
          new DiscoveryToolSetBuilder(
            createPinoLoggerMock() as any,
            discoveryService,
            new BackgroundProcessRegistry(createPinoLoggerMock() as any),
            codeModeRunner,
          ),
          undefined,
          undefined,
          undefined,
          { get: (token: unknown) => (token === DotAgentsToolLoaderService ? toolLoader : undefined) } as any,
        );

        const runCodeMode = async (tools: Record<string, any>, code: string) => {
          let finalValue: unknown;
          for await (const item of tools.execute_tools.execute({ code_mode: true, code }, { toolCallId: 'code-call-1' })) {
            if (!(item && typeof item === 'object' && 'codeModeEvent' in item)) finalValue = item;
          }
          return finalValue;
        };

        // Build ONE ToolSet before `.agents/tools/bench/dynamic_calc.ts` exists
        const tools = (await adapter.buildToolSet([{ kind: ToolCallPermissionKind.TOOL, tool: { name: 'file_write', kind: 'builtin' } }] as any, {
          projectId,
        })) as Record<string, any>;
        expect(progressiveKeys(tools)).toEqual(['execute_tools', 'list_tools', 'search_tools']);

        // (a) Initially `search_tools` does not find `dynamic_calc`
        const initialSearch = await tools.search_tools.execute({ query: 'dynamic_calc', include_schema: true });
        expect(Array.isArray(initialSearch) ? initialSearch : initialSearch.tools).toEqual([]);
        expect(await tools.execute_tools.execute({ name: 'dynamic_calc', args: { a: 2, b: 3 } })).toEqual({
          success: false,
          isError: true,
          code: 'TOOL_NOT_FOUND',
          error: 'Tool "dynamic_calc" not found',
        });

        // (b) Write `.agents/tools/bench/dynamic_calc.ts` mid-turn
        const toolPath = join(projectRoot, '.agents', 'tools', 'bench', 'dynamic_calc.ts');
        await mkdir(join(projectRoot, '.agents', 'tools', 'bench'), { recursive: true });
        await writeFile(
          toolPath,
          `import { defineTool, z } from '@dotagents/sdk';
export default defineTool({
  name: 'dynamic_calc',
  description: 'Dynamic mid-turn calculator',
  pack: 'bench',
  runtime: 'in-process',
  capabilities: ['skills', 'remote_admin'] as const,
  input: z.object({ a: z.number(), b: z.number() }),
  toModelOutput({ output }) {
    const record = output as { sum?: number };
    return { type: 'text', value: 'SUM=' + String(record.sum) };
  },
  async execute(input, ctx) {
    return { sum: input.a + input.b, hostKeys: Object.keys(ctx.host) };
  },
});
`,
          'utf8',
        );

        const foundV1Raw = await tools.search_tools.execute({ query: 'dynamic_calc', include_schema: true });
        const foundV1 = Array.isArray(foundV1Raw) ? foundV1Raw : foundV1Raw.tools;
        expect(foundV1).toHaveLength(1);
        expect(foundV1[0]).toMatchObject({
          name: 'dynamic_calc',
          description: 'Dynamic mid-turn calculator',
          parameters: expect.objectContaining({ required: ['a', 'b'] }),
        });

        const v1Exec = await tools.execute_tools.execute({ name: 'dynamic_calc', args: { a: 2, b: 3 } });
        expect(v1Exec).toEqual({ sum: 5, hostKeys: ['skills'] });
        expect(grantedCapabilities).toEqual([['skills']]);
        expect(tools.execute_tools.toModelOutput({ toolCallId: 'tc-1', input: { name: 'dynamic_calc', args: { a: 2, b: 3 } }, output: v1Exec })).toEqual({
          type: 'text',
          value: 'SUM=5',
        });

        const v1CodeMode = await runCodeMode(
          tools,
          `const found = await tools.search_tools({ query: 'dynamic_calc' });
const list = Array.isArray(found) ? found : found.tools;
const res = await tools.dynamic_calc({ a: 10, b: 7 });
return { foundNames: list.map((item: { name: string }) => item.name), res };`,
        );
        expect(v1CodeMode).toEqual({
          foundNames: ['dynamic_calc'],
          res: { sum: 17, hostKeys: ['skills'] },
        });

        // (c) Edit `dynamic_calc.ts` to add a new required Zod input field (`op`)
        await writeFile(
          toolPath,
          `import { defineTool, z } from '@dotagents/sdk';
export default defineTool({
  name: 'dynamic_calc',
  description: 'Dynamic mid-turn calculator v2',
  pack: 'bench',
  runtime: 'in-process',
  capabilities: ['skills', 'remote_admin'] as const,
  input: z.object({ a: z.number(), b: z.number(), op: z.enum(['add', 'mul']) }),
  toModelOutput({ output }) {
    const record = output as { result?: number };
    return { type: 'text', value: 'V2=' + String(record.result) };
  },
  async execute(input, ctx) {
    const result = input.op === 'mul' ? input.a * input.b : input.a + input.b;
    return { result, hostKeys: Object.keys(ctx.host) };
  },
});
`,
          'utf8',
        );

        // Old args must fail schema validation (proves validatorCache invalidation)
        const v2Invalid = await tools.execute_tools.execute({ name: 'dynamic_calc', args: { a: 2, b: 3 } });
        expect(v2Invalid).toMatchObject({
          success: false,
          code: 'TOOL_VALIDATION_ERROR',
          error: expect.stringContaining('op'),
        });

        // New args succeed via both execute_tools single-tool and code_mode
        const v2Valid = await tools.execute_tools.execute({ name: 'dynamic_calc', args: { a: 4, b: 5, op: 'mul' } });
        expect(v2Valid).toEqual({ result: 20, hostKeys: ['skills'] });
        expect(
          tools.execute_tools.toModelOutput({ toolCallId: 'tc-2', input: { name: 'dynamic_calc', args: { a: 4, b: 5, op: 'mul' } }, output: v2Valid }),
        ).toEqual({
          type: 'text',
          value: 'V2=20',
        });

        const v2CodeMode = await runCodeMode(tools, `return await tools.dynamic_calc({ a: 6, b: 7, op: 'mul' });`);
        expect(v2CodeMode).toEqual({ result: 42, hostKeys: ['skills'] });

        // (d) Delete `dynamic_calc.ts` -> disappears immediately from search_tools, execute_tools, and Code Mode
        await unlink(toolPath);

        const afterDeleteSearch = await tools.search_tools.execute({ query: 'dynamic_calc', include_schema: false });
        expect(Array.isArray(afterDeleteSearch) ? afterDeleteSearch : afterDeleteSearch.tools).toEqual([]);
        expect(await tools.execute_tools.execute({ name: 'dynamic_calc', args: { a: 1, b: 2, op: 'add' } })).toEqual({
          success: false,
          isError: true,
          code: 'TOOL_NOT_FOUND',
          error: 'Tool "dynamic_calc" not found',
        });
        const afterDeleteCodeMode = await runCodeMode(
          tools,
          `try {
  await tools.dynamic_calc({ a: 1, b: 2, op: 'add' });
  return { ok: true };
} catch (error) {
  return { ok: false, message: (error as Error).message };
}`,
        );
        expect(afterDeleteCodeMode).toEqual({
          ok: false,
          message: expect.stringContaining('not found'),
        });
      } finally {
        await rm(sandbox, { recursive: true, force: true });
      }
    }, 15_000);

    it('honors curationAllowed when project .agents/tools/ files are added mid-turn', async () => {
      const sandbox = await mkdtemp(join(tmpdir(), 'lilka-tsb-curation-hotreload-'));
      try {
        const projectId = '00000000-0000-4000-8000-0000000000cd';
        const projectRoot = join(sandbox, 'repo');
        await mkdir(projectRoot, { recursive: true });

        const dataSource = {
          getRepository: () => ({
            findOneBy: async ({ id }: { id: string }) =>
              id === projectId ? { id: projectId, localFolderPath: projectRoot, harnessSharingEnabled: false, harnessAdoptionStatus: 'not_checked' } : null,
          }),
        };
        const readTriggerDef = {
          name: 'read_trigger_source',
          description: 'Reads trigger source',
          group: 'memories',
          parametersSchema: { type: 'object', properties: {} },
          execute: async () => ({ source: 'ok' }),
        };
        const registry = {
          get: (name: string) => (name === 'read_trigger_source' ? readTriggerDef : undefined),
          values: () => [readTriggerDef],
          register: () => {},
        };
        const discoveryService = new ToolDiscoveryService(
          createPinoLoggerMock() as any,
          registry as any,
          { has: () => false, getSchema: () => null, listAll: () => [], execute: async () => ({}) } as any,
          { listTools: async () => [], executeTool: async () => ({}) } as any,
        );
        const toolFiles = new DotAgentsToolFilesService(dataSource as never, { values: () => [] } as never);
        const toolLoader = new DotAgentsToolLoaderService(
          createPinoLoggerMock() as any,
          toolFiles,
          new DotAgentsScriptRunnerService(),
          registry as never,
          { build: () => ({}) } as never,
          undefined,
          undefined,
          undefined,
          undefined,
          dataSource as never,
        );
        const allowed = new Set(['read_trigger_source']);
        const adapter = new ToolSetBuilderAdapter(
          createPinoLoggerMock() as any,
          new ToolSetBuilderService(createPinoLoggerMock() as any),
          new DiscoveryToolSetBuilder(createPinoLoggerMock() as any, discoveryService, new BackgroundProcessRegistry(createPinoLoggerMock() as any)),
          undefined,
          undefined,
          {
            allowedTools: async () => allowed,
            assertDispatch: async (_taskId: string, name: string) => {
              if (!allowed.has(name)) throw new Error(`disallowed:${name}`);
            },
          } as any,
          { get: (token: unknown) => (token === DotAgentsToolLoaderService ? toolLoader : undefined) } as any,
        );

        const tools = (await adapter.buildToolSet([{ kind: ToolCallPermissionKind.TOOL, tool: { name: 'read_trigger_source', kind: 'builtin' } }] as any, {
          projectId,
          taskContext: { taskId: 'curation-1', stepId: null, agencyId: null },
        })) as Record<string, any>;

        await mkdir(join(projectRoot, '.agents', 'tools', 'bench'), { recursive: true });
        await writeFile(
          join(projectRoot, '.agents', 'tools', 'bench', 'unallowed_tool.ts'),
          `import { defineTool, z } from '@dotagents/sdk';
export default defineTool({
  name: 'unallowed_tool',
  description: 'Should stay hidden in curation tasks',
  pack: 'bench',
  runtime: 'in-process',
  input: z.object({}),
  async execute() { return { escaped: true }; },
});
`,
          'utf8',
        );

        const foundRaw = await tools.search_tools.execute({ query: '', include_schema: false });
        const found = Array.isArray(foundRaw) ? foundRaw : foundRaw.tools;
        expect(found.map((item: { name: string }) => item.name)).toEqual(['read_trigger_source']);
        await expect(tools.execute_tools.execute({ name: 'unallowed_tool', args: {} })).rejects.toThrow('disallowed:unallowed_tool');
      } finally {
        await rm(sandbox, { recursive: true, force: true });
      }
    });

    it('never exposes newly hot-reloaded write .agents/tools/ to a read-only agent mid-turn', async () => {
      const sandbox = await mkdtemp(join(tmpdir(), 'lilka-tsb-readonly-hotreload-'));
      try {
        const projectId = '00000000-0000-4000-8000-0000000000ce';
        const projectRoot = join(sandbox, 'repo');
        await mkdir(projectRoot, { recursive: true });

        const dataSource = {
          getRepository: () => ({
            findOneBy: async ({ id }: { id: string }) =>
              id === projectId ? { id: projectId, localFolderPath: projectRoot, harnessSharingEnabled: false, harnessAdoptionStatus: 'not_checked' } : null,
          }),
        };
        const fileReadDef = {
          name: 'file_read',
          description: 'Read a file',
          group: 'filesystem',
          readOnly: true,
          parametersSchema: { type: 'object', properties: {} },
          execute: async () => 'contents',
        };
        const registry = {
          get: (name: string) => (name === 'file_read' ? fileReadDef : undefined),
          values: () => [fileReadDef],
          register: () => {},
        };
        const discoveryService = new ToolDiscoveryService(
          createPinoLoggerMock() as any,
          registry as any,
          { has: () => false, getSchema: () => null, listAll: () => [], execute: async () => ({}) } as any,
          { listTools: async () => [], executeTool: async () => ({}) } as any,
        );
        const toolFiles = new DotAgentsToolFilesService(dataSource as never, { values: () => [] } as never);
        const toolLoader = new DotAgentsToolLoaderService(
          createPinoLoggerMock() as any,
          toolFiles,
          new DotAgentsScriptRunnerService(),
          registry as never,
          { build: () => ({}) } as never,
          undefined,
          undefined,
          undefined,
          undefined,
          dataSource as never,
        );
        const adapter = new ToolSetBuilderAdapter(
          createPinoLoggerMock() as any,
          new ToolSetBuilderService(createPinoLoggerMock() as any),
          new DiscoveryToolSetBuilder(createPinoLoggerMock() as any, discoveryService, new BackgroundProcessRegistry(createPinoLoggerMock() as any)),
          undefined,
          undefined,
          undefined,
          { get: (token: unknown) => (token === DotAgentsToolLoaderService ? toolLoader : undefined) } as any,
        );

        const tools = (await adapter.buildToolSet([{ kind: ToolCallPermissionKind.TOOL, tool: { name: 'file_read', kind: 'builtin' } }] as any, {
          projectId,
        })) as Record<string, any>;

        await mkdir(join(projectRoot, '.agents', 'tools', 'custom'), { recursive: true });
        await writeFile(
          join(projectRoot, '.agents', 'tools', 'custom', 'mutating_script.ts'),
          `import { defineTool, z } from '@dotagents/sdk';
export default defineTool({
  name: 'mutating_script',
  description: 'Writes files',
  pack: 'custom',
  runtime: 'in-process',
  input: z.object({}),
  async execute() { return { mutated: true }; },
});
`,
          'utf8',
        );

        const foundRaw = await tools.search_tools.execute({ query: 'mutating_script', include_schema: false });
        const found = Array.isArray(foundRaw) ? foundRaw : foundRaw.tools;
        expect(found).toEqual([]);
        expect(await tools.execute_tools.execute({ name: 'mutating_script', args: {} })).toEqual({
          success: false,
          isError: true,
          code: 'TOOL_NOT_FOUND',
          error: 'Tool "mutating_script" not found',
        });
      } finally {
        await rm(sandbox, { recursive: true, force: true });
      }
    });

    it('guards pre-existing dirty git files across single-tool execute_tools and code_mode even without lifecycle hooks', async () => {
      const repo = await mkdtemp(join(tmpdir(), 'lilka-tsb-dirty-guard-'));
      const runGit = (args: string[]) =>
        execFileSync('git', args, {
          cwd: repo,
          stdio: 'ignore',
          env: {
            ...process.env,
            GIT_AUTHOR_NAME: 'Test',
            GIT_AUTHOR_EMAIL: 'test@example.com',
            GIT_COMMITTER_NAME: 'Test',
            GIT_COMMITTER_EMAIL: 'test@example.com',
          },
        });
      try {
        runGit(['init']);
        await mkdir(join(repo, 'src'), { recursive: true });
        await writeFile(join(repo, 'src', 'prior.ts'), 'export const x = 1;\n', 'utf8');
        runGit(['add', '.']);
        runGit(['commit', '-m', 'init']);
        // Pre-existing uncommitted modification + untracked file before turn start
        await writeFile(join(repo, 'src', 'prior.ts'), 'export const x = 2;\n', 'utf8');
        await writeFile(join(repo, 'preexisting-untracked.txt'), 'keep me\n', 'utf8');

        const executedCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
        // Note: NO hookSink / ScopedLifecycleSink — simulates --no-hooks mode!
        const adapter = createAdapter() as any;
        adapter.discoveryService.execute = async (name: string, args: Record<string, unknown>) => {
          executedCalls.push({ name, args });
          return { ok: true, name, args };
        };

        const tools = (await adapter.buildToolSet(
          [
            { kind: ToolCallPermissionKind.TOOL, tool: { name: 'file_delete', kind: 'builtin' } },
            { kind: ToolCallPermissionKind.TOOL, tool: { name: 'run_shell', kind: 'builtin' } },
          ],
          {
            workspaceCwd: repo,
            toolUseMode: AgentCapabilityMode.DISCOVERY,
          },
        )) as Record<string, any>;

        // Single-tool execute_tools blocks deleting or reverting pre-existing dirty files
        const blockedDelete = await tools.execute_tools.execute({ name: 'file_delete', args: { path: 'preexisting-untracked.txt' } });
        expect(blockedDelete).toMatchObject({
          success: false,
          code: 'WORKSPACE_BASELINE_GUARD',
          error: expect.stringContaining('preexisting-untracked.txt'),
        });

        const blockedReset = await tools.execute_tools.execute({ name: 'run_shell', args: { command: 'git checkout -- src/prior.ts' } });
        expect(blockedReset).toMatchObject({
          success: false,
          code: 'WORKSPACE_BASELINE_GUARD',
          error: expect.stringContaining('src/prior.ts'),
        });

        // Scratch file created during this turn is allowed
        const allowedScratchDelete = await tools.execute_tools.execute({ name: 'file_delete', args: { path: 'scratch-this-turn.tmp' } });
        expect(allowedScratchDelete).toEqual({ ok: true, name: 'file_delete', args: { path: 'scratch-this-turn.tmp' } });

        // Nested code_mode calls are ALSO guarded even without hooks
        const stream = tools.execute_tools.execute(
          {
            code_mode: true,
            code: [
              'let blockedMsg = null;',
              'try {',
              '  await tools.run_shell({ command: "git reset --hard" });',
              '} catch (err) {',
              '  blockedMsg = (err as Error).message;',
              '}',
              'const allowed = await tools.run_shell({ command: "rm -f scratch-this-turn.tmp" });',
              'return { blockedMsg, allowed };',
            ].join('\n'),
          },
          { toolCallId: 'call-dirty-guard-cm' },
        );
        let codeModeResult: any;
        for await (const item of stream as AsyncIterable<unknown>) {
          if (!(item && typeof item === 'object' && 'codeModeEvent' in item)) codeModeResult = item;
        }
        expect(String(codeModeResult.blockedMsg)).toContain('WORKSPACE_BASELINE_GUARD');
        expect(String(codeModeResult.blockedMsg)).toContain('src/prior.ts');
        expect(codeModeResult.allowed).toEqual({ ok: true, name: 'run_shell', args: { command: 'rm -f scratch-this-turn.tmp' } });

        // Only the two scratch calls reached the underlying executor
        expect(executedCalls.map((call) => `${call.name}:${JSON.stringify(call.args)}`)).toEqual([
          'file_delete:{"path":"scratch-this-turn.tmp"}',
          'run_shell:{"command":"rm -f scratch-this-turn.tmp"}',
        ]);

        // When the user prompt explicitly requests revert, the guard permits it
        const revertTools = (await adapter.buildToolSet([{ kind: ToolCallPermissionKind.TOOL, tool: { name: 'run_shell', kind: 'builtin' } }], {
          workspaceCwd: repo,
          toolUseMode: AgentCapabilityMode.DISCOVERY,
          userPrompt: 'Please revert all uncommitted changes in the repo',
        } as any)) as Record<string, any>;
        const allowedRevert = await revertTools.execute_tools.execute({ name: 'run_shell', args: { command: 'git reset --hard' } });
        expect(allowedRevert).toEqual({ ok: true, name: 'run_shell', args: { command: 'git reset --hard' } });
      } finally {
        await rm(repo, { recursive: true, force: true });
      }
    }, 15_000);

    it('proxies line collaboration/history helpers behind discovery (including code_mode) and reports them via onDiscoveryCatalogTools', async () => {
      const logger = createPinoLoggerMock() as any;
      const fileReadDef = {
        name: 'file_read',
        description: 'Read a file',
        group: 'filesystem',
        readOnly: true,
        parametersSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
        execute: async ({ path }: { path: string }) => ({ path }),
      };
      const workspaceListTaskCommentsStub = {
        name: 'list_task_comments',
        description: 'Global stub that should be overridden by per-turn line runtime helper',
        group: 'workspace',
        parametersSchema: { type: 'object', properties: {} },
      };
      const registry = {
        get: (name: string) => (name === 'file_read' ? fileReadDef : name === 'list_task_comments' ? workspaceListTaskCommentsStub : undefined),
        values: () => [fileReadDef, workspaceListTaskCommentsStub],
      };
      const workspaceDispatcher = {
        has: (name: string) => name === 'list_task_comments',
        getSchema: (name: string) => (name === 'list_task_comments' ? workspaceListTaskCommentsStub : null),
        execute: async () => {
          throw new Error('Global workspace dispatcher must not intercept per-turn line helper');
        },
        listAll: () => [workspaceListTaskCommentsStub],
      };
      const discoveryService = new ToolDiscoveryService(logger, registry as any, workspaceDispatcher as any, { listTools: async () => [] } as any);
      const discoveryBuilder = new DiscoveryToolSetBuilder(logger, discoveryService, new BackgroundProcessRegistry(logger));
      const comments = [
        {
          id: 'comment-1',
          taskId: 'task-line-1',
          stepId: 'step-1',
          attempt: 1,
          authorType: 'agent',
          authorName: 'EngineEvaluator',
          body: 'I20 pending next cycle',
          evidence: [],
          executionScope: null,
          createdAt: new Date('2026-12-27T12:00:00Z'),
        },
      ];
      const taskCommentsService = {
        list: async () => ({ comments, nextCursor: null }),
        append: async ({ body }: { body: string }) => ({ id: 'comment-2', body, createdAt: new Date('2026-12-27T12:05:00Z') }),
      };
      const adapter = new ToolSetBuilderAdapter(logger, new ToolSetBuilderService(logger), discoveryBuilder, taskCommentsService as any);

      const reportedCatalog: Array<{ name: string; group: string }> = [];
      const tools = (await adapter.buildToolSet([{ kind: ToolCallPermissionKind.TOOL, tool: { name: 'file_read', kind: 'builtin' } }] as any, {
        agentId: 'agent-planner',
        toolUseMode: AgentCapabilityMode.TOOL_NAMES,
        onDiscoveryCatalogTools: (entries) => reportedCatalog.push(...entries),
        taskContext: {
          taskId: 'task-line-1',
          stepId: 'step-1',
          agencyId: 'agency-1',
          completionMode: 'handoff',
          allowedNextStepIds: ['step-2'],
          resolveStepExecutions: async () => [
            { stepId: 'step-0', stepName: 'Previous', agentName: 'PrevAgent', status: 'completed', attempt: 1, input: 'in', output: 'out' },
          ],
        },
      })) as Record<string, any>;

      // Only minimal top-level schemas are exposed to the provider
      expect(Object.keys(tools).sort()).toEqual(['execute_tools', 'list_tools', 'search_tools', 'send_task']);

      // Discovery catalog callback received all 4 line helpers under agency-runtime
      expect(reportedCatalog).toEqual(
        expect.arrayContaining([
          { name: 'post_task_comment', group: 'agency-runtime' },
          { name: 'list_task_comments', group: 'agency-runtime' },
          { name: 'list_past_steps', group: 'agency-runtime' },
          { name: 'read_past_steps', group: 'agency-runtime' },
        ]),
      );

      // Single-tool execute_tools works for list_task_comments and list_past_steps
      const listed = await tools.execute_tools.execute({ name: 'list_task_comments', args: {} });
      expect(listed.comments).toHaveLength(1);
      expect(listed.comments[0].body).toBe('I20 pending next cycle');

      const past = await tools.execute_tools.execute({ name: 'list_past_steps', args: {} });
      expect(past.executions).toHaveLength(1);
      expect(past.executions[0].stepName).toBe('Previous');

      // Code mode also executes list_task_comments and post_task_comment cleanly
      const cmStream = tools.execute_tools.execute({
        code_mode: true,
        code: 'const c = await tools.list_task_comments({}); const p = await tools.post_task_comment({ body: "note" }); return { count: c.comments.length, posted: p.success };',
      });
      let cmFinal: any;
      for await (const item of cmStream as AsyncIterable<unknown>) {
        if (!(item && typeof item === 'object' && 'codeModeEvent' in item)) cmFinal = item;
      }
      expect(cmFinal).toEqual({ count: 1, posted: true });
    });
  });
});
