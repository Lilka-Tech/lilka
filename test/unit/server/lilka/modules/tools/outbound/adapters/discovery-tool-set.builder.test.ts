import { describe, expect, it, mock } from 'bun:test';
import { CodeModeRunnerService } from '@/server/lilka/tools/application/services/code-mode-runner.service';
import { BackgroundProcessRegistry } from '@/server/lilka/tools/domain/services/background-process-registry.service';
import { DEFAULT_TOOL_OUTPUT_MAX_BYTES } from '@/server/lilka/tools/domain/services/tool-output-pruner';
import { DiscoveryToolSetBuilder, formatCodeModeBlockedMessage } from '@/server/lilka/tools/outbound/adapters/discovery-tool-set.builder';
import {
  InstructionTools,
  MetaDiscoveryTools,
  PROGRESSIVE_MCP_INSTRUCTIONS_NAME,
  PROGRESSIVE_SKILL_INSTRUCTIONS_NAME,
  PROGRESSIVE_TOOL_INSTRUCTIONS_NAME,
} from '@/server/lilka/tools/outbound/tools/runtime';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { isAsyncIterable } from '@/server/shared/helpers/async-iterable.helper';

const mockLogger = { debug: mock(() => {}), error: mock(() => {}), info: mock(() => {}), warn: mock(() => {}) } as any;

function buildBuilder(definitions: Record<string, any> = {}, withCodeModeRunner = true) {
  const discoveryService = {
    listCatalog: mock(async (permissions: string[], _ctx: any, opts?: any) => {
      if (opts?.group) {
        return {
          group: opts.group,
          tools: permissions.map((name) => ({ name, description: `Tool ${name}`, group: opts.group })),
          total: permissions.length,
          offset: opts.offset ?? 0,
          hasMore: false,
          matchMode: 'catalog',
        };
      }
      return {
        groups: [{ group: 'filesystem', description: 'Local files', toolCount: permissions.length, tools: permissions }],
        totalGroups: 1,
        totalTools: permissions.length,
        offset: opts?.offset ?? 0,
        hasMore: false,
        matchMode: 'groups',
      };
    }),
    search: mock(async () => [{ name: 'file_read', description: 'reads a file', kind: 'builtin', scope: 'builtin' }]),
    execute: mock(async () => ({ result: 'tool executed' })),
    findMcp: mock(async () => [{ name: 'brave_search', description: 'search', server: 'brave' }]),
    executeMcp: mock(async () => ({ result: 'mcp executed' })),
    hasExecutableTool: mock(() => false),
    getDefinition: mock((name: string) => definitions[name] ?? null),
  } as any;
  const registry = new BackgroundProcessRegistry(mockLogger);
  const runner = withCodeModeRunner ? new CodeModeRunnerService() : undefined;
  const builder = new DiscoveryToolSetBuilder(mockLogger, discoveryService, registry, runner);
  return { builder, discoveryService, registry, runner };
}

function buildCatalogMetaOutcome(offset: number) {
  return {
    tools: [{ name: 'file_read', description: 'read' }],
    total: 25,
    offset,
    hasMore: true,
    nextOffset: offset + 1,
    groups: { filesystem: 15, workspace: 10 },
    matchMode: 'catalog',
  };
}

function buildSingleMetaOutcome(opts?: { offset?: number; format?: string; names?: string[] }) {
  const signature = opts?.format === 'typescript' ? { signature: 'file_read(args: { path: string }): Promise<unknown>' } : {};
  return {
    tools: [{ name: 'file_read', description: 'read', ...signature }],
    total: 1,
    offset: opts?.offset ?? 0,
    hasMore: false,
    matchMode: opts?.names ? 'names' : 'specific',
  };
}

function createUniformSearchWithMetaMock() {
  return mock(async (query: string, _inc: boolean, _perms: string[], _ctx: any, opts?: any) => {
    if (query === '*') return buildCatalogMetaOutcome(opts?.offset ?? 0);
    if (query === '[bad') {
      return { tools: [], total: 0, offset: 0, hasMore: false, matchMode: 'invalid_regex', error: 'Invalid regular expression syntax' };
    }
    return buildSingleMetaOutcome(opts);
  });
}

async function collectCodeModeStream(iterable: unknown): Promise<{ events: Array<Record<string, unknown>>; final: unknown }> {
  const events: Array<Record<string, unknown>> = [];
  let final: unknown;
  for await (const item of iterable as AsyncIterable<unknown>) {
    if (item && typeof item === 'object' && 'codeModeEvent' in item) {
      events.push((item as { codeModeEvent: Record<string, unknown> }).codeModeEvent);
    } else {
      final = item;
    }
  }
  return { events, final };
}

describe('DiscoveryToolSetBuilder (3-tool progressive discovery + unified execute_tools)', () => {
  it('exposes ONLY list_tools, search_tools, execute_tools in MetaDiscoveryTools and crisp English prompts without await_process', () => {
    expect(Object.keys(MetaDiscoveryTools).sort()).toEqual(['execute_tools', 'list_tools', 'search_tools']);
    const toolPrompt = InstructionTools[PROGRESSIVE_TOOL_INSTRUCTIONS_NAME].description;
    const mcpPrompt = InstructionTools[PROGRESSIVE_MCP_INSTRUCTIONS_NAME].description;
    const skillPrompt = InstructionTools[PROGRESSIVE_SKILL_INSTRUCTIONS_NAME].description;

    expect(toolPrompt).toContain('list_tools');
    expect(toolPrompt).toContain('search_tools');
    expect(toolPrompt).toContain('execute_tools');
    expect(toolPrompt).toContain('code_mode: true');
    expect(toolPrompt).not.toContain('await_process');
    expect(toolPrompt).not.toContain('execute_tool`');
    expect(mcpPrompt).toContain('execute_tools');
    expect(skillPrompt).toContain('execute_tools');
  });

  it('builds no tools when no tools or MCPs are permitted', async () => {
    const { builder } = buildBuilder();
    expect(Object.keys(await builder.build([], []))).toEqual([]);
  });

  it('builds ONLY list_tools, search_tools, execute_tools when tools or MCPs are permitted (never top-level execute)', async () => {
    const { builder } = buildBuilder({
      execute: {
        name: 'execute',
        description: 'legacy code mode',
        parametersSchema: { type: 'object', properties: { code: { type: 'string' } } },
        directExpose: true,
        execute: async () => 'legacy',
      },
    });
    expect(Object.keys(await builder.build(['file_read'], [])).sort()).toEqual(['execute_tools', 'list_tools', 'search_tools']);
    expect(Object.keys(await builder.build([], ['brave'])).sort()).toEqual(['execute_tools', 'list_tools', 'search_tools']);
    expect(Object.keys(await builder.build(['file_read'], ['brave'])).sort()).toEqual(['execute_tools', 'list_tools', 'search_tools']);
    // Historical DB permission for `execute` must never expose top-level `execute`
    expect(Object.keys(await builder.build(['execute', 'file_read'], [])).sort()).toEqual(['execute_tools', 'list_tools', 'search_tools']);
    expect(Object.keys(await builder.build(['execute'], []))).toEqual([]);
  });

  it('list_tools delegates to ToolDiscoveryService.listCatalog with permitted capabilities and options', async () => {
    const { builder, discoveryService } = buildBuilder();
    const tools = (await builder.build(['file_read', 'git_status'], ['github'])) as any;

    const result = await tools.list_tools.execute({ group: 'filesystem', query: 'read', limit: 10, offset: 0, format: 'typescript' });

    expect(discoveryService.listCatalog).toHaveBeenCalledWith(['file_read', 'git_status'], expect.objectContaining({ permittedMcpNames: ['github'] }), {
      group: 'filesystem',
      query: 'read',
      limit: 10,
      offset: 0,
      format: 'typescript',
    });
    expect(result).toMatchObject({ group: 'filesystem', matchMode: 'catalog' });
  });

  it('search_tools delegates to ToolDiscoveryService.search with the permitted capabilities', async () => {
    const { builder, discoveryService } = buildBuilder();
    const tools = (await builder.build(['file_read', 'git_status'], ['github'])) as any;

    await tools.search_tools.execute({ query: 'file', include_schema: true });

    expect(discoveryService.search).toHaveBeenCalledWith('file', true, ['file_read', 'git_status'], expect.objectContaining({ permittedMcpNames: ['github'] }));
  });

  it('execute_tools forwards parsed arguments, aliases, and sibling-flattened arguments in single-tool mode', async () => {
    const { builder, discoveryService } = buildBuilder();
    const tools = (await builder.build(['file_read', 'calculate', 'dir_list'], [])) as any;

    const result = await tools.execute_tools.execute({ name: 'file_read', arguments: { path: '/tmp/x' } });
    expect(discoveryService.execute).toHaveBeenCalledWith(
      'file_read',
      { path: '/tmp/x' },
      ['file_read', 'calculate', 'dir_list'],
      undefined,
      [],
      expect.any(Object),
    );
    expect(result).toEqual({ result: 'tool executed' });

    await tools.execute_tools.execute({ name: 'calculate', parameters: { expression: '1+1' } });
    expect(discoveryService.execute).toHaveBeenLastCalledWith(
      'calculate',
      { expression: '1+1' },
      ['file_read', 'calculate', 'dir_list'],
      undefined,
      [],
      expect.any(Object),
    );

    await tools.execute_tools.execute({ name: 'dir_list', path: '/workspace' });
    expect(discoveryService.execute).toHaveBeenLastCalledWith(
      'dir_list',
      { path: '/workspace' },
      ['file_read', 'calculate', 'dir_list'],
      undefined,
      [],
      expect.any(Object),
    );
  });

  it('execute_tools runs in the background and returns a processId in ASYNC mode', async () => {
    const { builder, registry } = buildBuilder();
    const tools = (await builder.build(['file_read'], [], { toolExecutionMode: ToolExecutionMode.ASYNC })) as any;

    const result = (await tools.execute_tools.execute({ name: 'file_read', arguments: {}, blocking: false })) as { processId: string; status: string };

    expect(result.status).toBe('running');
    expect(result.processId).toBeTruthy();

    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(registry.getStatus(result.processId)).toMatchObject({ status: 'completed', result: { result: 'tool executed' } });
  });

  it('does not advertise delegation tools without a native interceptor', async () => {
    const { builder, discoveryService } = buildBuilder();
    expect(Object.keys(await builder.build(['spawn_subagent', 'spawn_subagent_team']))).toEqual([]);
    const mixed = await builder.build(['spawn_subagent', 'file_read']);
    await (mixed.search_tools as any).execute({ query: '', include_schema: false });
    expect(discoveryService.search).toHaveBeenCalledWith('', false, ['file_read'], expect.any(Object));
  });

  it('advertises a delegation tool backed by a DotAgents bridge even without the interceptor', async () => {
    const { builder, discoveryService } = buildBuilder();
    discoveryService.hasExecutableTool = mock((name: string) => name === 'inspect_subagent_delivery');

    const tools = await builder.build(['inspect_subagent_delivery', 'spawn_subagent']);

    expect(Object.keys(tools).sort()).toEqual(['execute_tools', 'list_tools', 'search_tools']);
    await (tools.search_tools as any).execute({ query: '', include_schema: false });
    expect(discoveryService.search).toHaveBeenCalledWith('', false, ['inspect_subagent_delivery'], expect.any(Object));
  });

  it('execute_tools routes MCP candidates and supports ASYNC background execution for MCP tools', async () => {
    const { builder, discoveryService, registry } = buildBuilder();
    const tools = (await builder.build([], ['brave'], { toolExecutionMode: ToolExecutionMode.ASYNC })) as any;

    await tools.execute_tools.execute({ name: 'brave_search', arguments: { q: 'lilka' } });
    expect(discoveryService.execute).toHaveBeenCalledWith(
      'brave_search',
      { q: 'lilka' },
      [],
      undefined,
      [],
      expect.objectContaining({ permittedMcpNames: ['brave'] }),
    );

    const bg = (await tools.execute_tools.execute({ name: 'brave_search', arguments: { q: 'lilka' }, blocking: false })) as {
      processId: string;
      status: string;
    };
    expect(bg).toMatchObject({ status: 'running', tool: 'brave_search' });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(registry.getStatus(bg.processId)).toMatchObject({ status: 'completed', result: { result: 'tool executed' } });
  });

  it('streams Code Mode through execute_tools({ code_mode: true, code }) and supports tools.list_tools / tools.search_tools', async () => {
    const { builder, discoveryService } = buildBuilder({}, false);
    discoveryService.execute = mock(async (name: string, args: Record<string, unknown>) => {
      if (name === 'file_read') return `content:${String(args.path)}`;
      return { name, args };
    });
    const tools = (await builder.build(['file_read', 'git_status'], [])) as any;

    expect(tools.execute_tools.execute.isStreamingCall({ code_mode: true, code: 'return 1;' })).toBe(true);
    expect(tools.execute_tools.execute.isStreamingCall({ code: 'return 1;' })).toBe(true);
    expect(tools.execute_tools.execute.isStreamingCall({ name: 'file_read', args: { path: 'a.ts' } })).toBe(false);

    const stream = tools.execute_tools.execute(
      {
        code_mode: true,
        code: [
          'const keys = Object.keys(tools);',
          'const listed = await tools.list_tools({});',
          'const found = await tools.search_tools({ query: "file" });',
          'const [a, b] = await Promise.all([tools.file_read({ path: "a.ts" }), tools.file_read({ path: "b.ts" })]);',
          'console.log("chained");',
          'return { keys, groupCount: listed.totalGroups, foundCount: found.total, files: [a, b] };',
        ].join('\n'),
      },
      { toolCallId: 'call-cm-1' },
    );
    expect(isAsyncIterable(stream)).toBe(true);

    const { events, final } = await collectCodeModeStream(stream);
    expect(events.some((e) => e.type === 'code-mode-tool-call' && e.toolName === 'file_read' && e.parentToolCallId === 'call-cm-1')).toBe(true);
    expect(events.some((e) => e.type === 'code-mode-tool-result' && e.toolName === 'file_read' && e.status === 'done')).toBe(true);
    expect(events.some((e) => e.type === 'code-mode-log' && e.text === 'chained')).toBe(true);
    expect(final).toEqual({
      result: {
        keys: ['file_read', 'git_status'],
        groupCount: 1,
        foundCount: 1,
        files: ['content:a.ts', 'content:b.ts'],
      },
      logs: 'chained',
    });
  });

  it('blocks control-flow, wrapper, and long-running tools inside code mode with actionable execute_tools hints', async () => {
    const { builder } = buildBuilder();
    const tools = (await builder.build(['file_read', 'create_task', 'wait_for_task', 'await_process'], [])) as any;

    const { final } = await collectCodeModeStream(
      tools.execute_tools.execute(
        {
          code_mode: true,
          code: [
            'const results = {};',
            'for (const name of ["execute", "execute_tools", "execute_tool", "create_task", "wait_for_task", "await_process", "spawn_subagent", "spawn_subagent_team"]) {',
            '  try {',
            '    await tools[name]({});',
            '    results[name] = "ALLOWED";',
            '  } catch (err) {',
            '    results[name] = (err as Error).message;',
            '  }',
            '}',
            'return { keys: Object.keys(tools), results };',
          ].join('\n'),
        },
        { toolCallId: 'call-block' },
      ),
    );

    const out = final as { keys: string[]; results: Record<string, string> };
    const expectedWrapperHint =
      'Do not call tools.execute_tools inside code_mode — call the target tool directly via await tools.<name>(args) (e.g. await tools.file_read({ path: "..." }) or await tools.run_shell({ command: "..." })).';
    expect(out.keys).toEqual(['file_read']);
    expect(out.results.create_task).toContain('execute_tools({ name: "create_task", args: ... }) without code_mode: true.');
    expect(out.results.wait_for_task).toContain('execute_tools({ name: "wait_for_task", args: ... }) without code_mode: true.');
    expect(out.results.await_process).toContain('execute_tools({ name: "await_process", args: ... }) without code_mode: true.');
    expect(out.results.execute_tools).toBe(expectedWrapperHint);
    expect(out.results.execute_tool).toBe(expectedWrapperHint);
    expect(out.results.execute).toBe(expectedWrapperHint);
    expect(out.results.execute_tools).not.toContain('name: "execute_tools"');
    expect(out.results.send_task).toBeUndefined();

    expect(formatCodeModeBlockedMessage('list_tools')).toBe('Call list_tools(...) as a top-level tool directly, not inside code_mode.');
    expect(formatCodeModeBlockedMessage('search_tools')).toBe('Call search_tools(...) as a top-level tool directly, not inside code_mode.');

    expect(await tools.execute_tools.execute({ name: 'list_tools', args: {} })).toEqual({
      success: false,
      isError: true,
      code: 'DIRECT_TOOL_CALL_REQUIRED',
      error: 'Call list_tools(...) as a top-level tool directly, not inside execute_tools.',
    });
    expect(await tools.execute_tools.execute({ name: 'search_tools', args: { query: 'file' } })).toEqual({
      success: false,
      isError: true,
      code: 'DIRECT_TOOL_CALL_REQUIRED',
      error: 'Call search_tools(...) as a top-level tool directly, not inside execute_tools.',
    });
  });

  it('returns an actionable error when code_mode: true is called with empty code and formats multimodal __lilkaMedia output', async () => {
    const { builder } = buildBuilder();
    const tools = (await builder.build(['file_read'], [])) as any;

    const { final } = await collectCodeModeStream(tools.execute_tools.execute({ code_mode: true, code: '   ' }));
    expect(final).toEqual({
      success: false,
      isError: true,
      code: 'INVALID_TOOL_CALL',
      error: 'Invalid execute_tools code_mode call: provide a non-empty `code` snippet calling authorized tools via await tools.<name>(args).',
    });

    const multimodal = tools.execute_tools.toModelOutput({
      toolCallId: 'call-img',
      input: { code_mode: true, code: 'return await tools.shot({});' },
      output: { ok: true, __lilkaMedia: [{ data: 'AAAA', mimeType: 'image/png' }] },
    });
    expect(multimodal).toEqual({
      type: 'content',
      value: [
        { type: 'image', data: 'AAAA', mimeType: 'image/png' },
        { type: 'text', text: '{"ok":true}' },
      ],
    });
  });

  it('streams a non-retired directExpose tool flagged as streaming even when execute is a plain function', async () => {
    const { builder } = buildBuilder({
      streamer: {
        name: 'streamer',
        description: 'streams',
        parametersSchema: { type: 'object', properties: {} },
        directExpose: true,
        streaming: true,
        execute: () =>
          (async function* () {
            yield 'a';
            yield 'b';
          })(),
      },
    });
    const tools = (await builder.build(['streamer'], [])) as any;

    const values: unknown[] = [];
    for await (const value of tools.streamer.execute({}, { toolCallId: 'call-2' })) values.push(value);
    expect(values).toEqual(['a', 'b']);
  });

  it('hot-reloads dynamic project tools across list_tools, search_tools, execute_tools, toModelOutput, and code_mode while honoring allowDynamicTool', async () => {
    const dynamicTools = new Map<string, any>();
    const { builder, discoveryService } = buildBuilder();
    discoveryService.search = mock(async (query: string, _includeSchema: boolean, permissions: string[], context?: any) => {
      return permissions
        .map((name) => context?.customTools?.get(name))
        .filter((def: any) => def && (!query || def.name.includes(query)))
        .map((def: any) => ({ name: def.name, description: def.description }));
    });
    discoveryService.execute = mock(async (name: string, args: Record<string, unknown>, permissions: string[], _s: any, _r: any, context?: any) => {
      if (!permissions.includes(name)) return { error: `Permission denied for tool "${name}"` };
      const def = context?.customTools?.get(name);
      if (!def?.execute) return { error: `Tool "${name}" not found` };
      return def.execute(args);
    });

    const tools = (await builder.build([], [], {
      resolveProjectTools: async () => new Map(dynamicTools),
      allowDynamicTool: (name) => name !== 'disallowed_tool',
    })) as any;

    expect(Object.keys(tools).sort()).toEqual(['execute_tools', 'list_tools', 'search_tools']);
    expect(await tools.search_tools.execute({ query: 'dynamic', include_schema: false })).toEqual({
      tools: [],
      total: 0,
      offset: 0,
      hasMore: false,
      matchMode: 'specific',
    });

    dynamicTools.set('dynamic_calc', {
      name: 'dynamic_calc',
      description: 'Dynamic calculator',
      group: 'bench',
      parametersSchema: { type: 'object', properties: { n: { type: 'number' } }, required: ['n'] },
      execute: async (args: { n: number }) => ({ doubled: args.n * 2 }),
      toModelOutput: ({ output }: { output: { doubled: number } }) => ({ type: 'text', value: `RESULT=${output.doubled}` }),
    });
    dynamicTools.set('dynamic_direct', {
      name: 'dynamic_direct',
      description: 'Direct tool added mid-turn',
      group: 'bench',
      directExpose: true,
      parametersSchema: { type: 'object', properties: {} },
      execute: async () => ({ via: 'mid-turn-direct' }),
    });
    dynamicTools.set('disallowed_tool', {
      name: 'disallowed_tool',
      description: 'Blocked by curation allowlist',
      group: 'bench',
      parametersSchema: { type: 'object', properties: {} },
      execute: async () => ({ secret: true }),
    });

    const found = await tools.search_tools.execute({ query: '', include_schema: false });
    expect(found.tools.map((item: { name: string }) => item.name).sort()).toEqual(['dynamic_calc', 'dynamic_direct']);

    const execResult = await tools.execute_tools.execute({ name: 'dynamic_calc', args: { n: 21 } });
    expect(execResult).toEqual({ doubled: 42 });
    expect(tools.execute_tools.toModelOutput({ toolCallId: 'c-1', input: { name: 'dynamic_calc', args: { n: 21 } }, output: execResult })).toEqual({
      type: 'text',
      value: 'RESULT=42',
    });

    expect(await tools.execute_tools.execute({ name: 'dynamic_direct', args: {} })).toEqual({ via: 'mid-turn-direct' });

    const { final: cmResult } = await collectCodeModeStream(
      tools.execute_tools.execute({
        code_mode: true,
        code: 'return { keys: Object.keys(tools), calc: await tools.dynamic_calc({ n: 5 }), direct: await tools.dynamic_direct({}) };',
      }),
    );
    expect(cmResult).toEqual({
      keys: ['dynamic_calc', 'dynamic_direct'],
      calc: { doubled: 10 },
      direct: { via: 'mid-turn-direct' },
    });

    expect(await tools.execute_tools.execute({ name: 'disallowed_tool', args: {} })).toEqual({
      error: 'Permission denied for tool "disallowed_tool"',
    });

    dynamicTools.delete('dynamic_calc');
    const afterDelete = await tools.search_tools.execute({ query: 'dynamic_calc', include_schema: false });
    expect(afterDelete.tools).toEqual([]);
    expect(await tools.execute_tools.execute({ name: 'dynamic_calc', args: { n: 1 } })).toEqual({
      error: 'Permission denied for tool "dynamic_calc"',
    });
  });

  it('prunes oversized execute_tools outputs before returning them to the model', async () => {
    const { builder } = buildBuilder({
      grep_search: {
        name: 'grep_search',
        description: 'Search files',
        group: 'workspace',
        parametersSchema: { type: 'object', properties: {} },
      },
    });

    const tools = (await builder.build(['grep_search'], [])) as any;
    const hugeOutput = { matches: Array.from({ length: 2_500 }, (_, i) => `src/file-${i}.ts:${i}: ${'x'.repeat(80)}`) };
    const formatted = tools.execute_tools.toModelOutput({
      toolCallId: 'call-big',
      input: { name: 'grep_search', args: { query: '.' } },
      output: hugeOutput,
    });

    expect(formatted.type).toBe('json');
    expect(formatted.value.truncated).toBe(true);
    expect(Buffer.byteLength(JSON.stringify(formatted.value), 'utf8')).toBeLessThanOrEqual(DEFAULT_TOOL_OUTPUT_MAX_BYTES);
  });

  it('unwraps nested execute_tools/execute_tool calls (depth <= 2) and hints on directExpose tools', async () => {
    const { builder, discoveryService } = buildBuilder({
      custom_direct: {
        name: 'custom_direct',
        description: 'custom direct tool',
        parametersSchema: { type: 'object', properties: {} },
        directExpose: true,
        execute: async () => 'ok',
      },
    });
    const tools = (await builder.build(['custom_direct', 'file_read'], [])) as any;

    await tools.execute_tools.execute({ name: 'execute_tools', args: { name: 'file_read', args: { path: 'a.ts' } } });
    expect(discoveryService.execute).toHaveBeenLastCalledWith('file_read', { path: 'a.ts' }, ['file_read'], undefined, [], expect.any(Object));

    await tools.execute_tools.execute({ name: 'execute_tool', args: { name: 'execute_tools', args: { name: 'file_read', path: 'b.ts' } } });
    expect(discoveryService.execute).toHaveBeenLastCalledWith('file_read', { path: 'b.ts' }, ['file_read'], undefined, [], expect.any(Object));

    const directHint = await tools.execute_tools.execute({ name: 'custom_direct', args: {} });
    expect(directHint).toEqual({
      success: false,
      isError: true,
      code: 'DIRECT_TOOL_CALL_REQUIRED',
      error: 'Tool "custom_direct" is exposed directly; call it directly instead of via execute_tools.',
    });
  });

  it('unwraps nested execute_tools code_mode payloads ({ name: "execute_tools", args: { code } } and { name: "execute_tools", code }) cleanly', async () => {
    const { builder, discoveryService } = buildBuilder();
    discoveryService.execute = mock(async (name: string, args: Record<string, unknown>) => ({ called: name, args }));
    const tools = (await builder.build(['file_read', 'custom_code_tool'], [])) as any;

    const nestedWithFlag = { name: 'execute_tools', args: { code_mode: true, code: 'return await tools.file_read({ path: "a.ts" });', timeoutMs: 5000 } };
    const nestedWithoutFlag = { name: 'execute_tools', args: { code: 'return await tools.file_read({ path: "b.ts" });' } };
    const siblingCode = { name: 'execute_tools', code: 'return await tools.file_read({ path: "c.ts" });' };
    const doubleNested = { name: 'execute_tool', args: { name: 'execute_tools', args: { code: 'return await tools.file_read({ path: "d.ts" });' } } };

    expect(tools.execute_tools.execute.isStreamingCall(nestedWithFlag)).toBe(true);
    expect(tools.execute_tools.execute.isStreamingCall(nestedWithoutFlag)).toBe(true);
    expect(tools.execute_tools.execute.isStreamingCall(siblingCode)).toBe(true);
    expect(tools.execute_tools.execute.isStreamingCall(doubleNested)).toBe(true);
    expect(tools.execute_tools.execute.isStreamingCall({ name: 'custom_code_tool', code: 'literal-arg' })).toBe(false);

    expect((await collectCodeModeStream(tools.execute_tools.execute(nestedWithFlag))).final).toEqual({
      called: 'file_read',
      args: { path: 'a.ts' },
    });
    expect((await collectCodeModeStream(tools.execute_tools.execute(nestedWithoutFlag))).final).toEqual({
      called: 'file_read',
      args: { path: 'b.ts' },
    });
    expect((await collectCodeModeStream(tools.execute_tools.execute(siblingCode))).final).toEqual({
      called: 'file_read',
      args: { path: 'c.ts' },
    });
    expect((await collectCodeModeStream(tools.execute_tools.execute(doubleNested))).final).toEqual({
      called: 'file_read',
      args: { path: 'd.ts' },
    });

    // Empty wrapper args without code still fails validation cleanly
    expect(await tools.execute_tools.execute({ name: 'execute_tools', args: {} })).toEqual({
      success: false,
      isError: true,
      code: 'INVALID_TOOL_CALL',
      error: 'Invalid execute_tools call: pass the target tool name (e.g. name: "file_write") in `name`, not "execute_tools".',
    });
    // Non-wrapper tool with a `code` parameter stays in single-tool mode
    expect(await tools.execute_tools.execute({ name: 'custom_code_tool', args: { code: 'literal-arg' } })).toEqual({
      called: 'custom_code_tool',
      args: { code: 'literal-arg' },
    });
  });

  it('always returns a uniform search_tools envelope with pagination, groups, names, format, and toModelOutput', async () => {
    const { builder, discoveryService } = buildBuilder();
    discoveryService.searchWithMeta = createUniformSearchWithMetaMock();

    const tools = (await builder.build(['file_read'], [])) as any;

    const single = await tools.search_tools.execute({ query: 'file_read' });
    expect(single).toEqual({
      tools: [{ name: 'file_read', description: 'read' }],
      total: 1,
      offset: 0,
      hasMore: false,
      matchMode: 'specific',
    });
    expect(tools.search_tools.toModelOutput({ toolCallId: 's-1', input: { query: 'file_read' }, output: single })).toEqual({
      type: 'json',
      value: single,
    });

    const catalog = await tools.search_tools.execute({ query: '*', offset: 10 });
    expect(catalog).toEqual({
      tools: [{ name: 'file_read', description: 'read' }],
      total: 25,
      offset: 10,
      hasMore: true,
      nextOffset: 11,
      groups: { filesystem: 15, workspace: 10 },
      matchMode: 'catalog',
    });

    const byNames = await tools.search_tools.execute({ names: ['file_read'], format: 'typescript' });
    expect(byNames).toEqual({
      tools: [{ name: 'file_read', description: 'read', signature: 'file_read(args: { path: string }): Promise<unknown>' }],
      total: 1,
      offset: 0,
      hasMore: false,
      matchMode: 'names',
    });
    expect(discoveryService.searchWithMeta).toHaveBeenLastCalledWith('', false, ['file_read'], expect.any(Object), {
      names: ['file_read'],
      format: 'typescript',
    });

    expect(await tools.search_tools.execute({ query: '[bad', mode: 'regex' })).toEqual({
      tools: [],
      total: 0,
      offset: 0,
      hasMore: false,
      matchMode: 'invalid_regex',
      error: 'Invalid regular expression syntax',
    });
  });

  it('streams AsyncIterable tools such as create_task through execute_tools single-tool mode', async () => {
    const makeDef = (name: string) => ({
      name,
      description: `Tool ${name}`,
      group: 'workspace',
      parametersSchema: { type: 'object', properties: {} },
      execute: async () => ({ ok: name }),
    });
    const streamingCreateTask = {
      name: 'create_task',
      description: 'Create and run a Line task with streaming progress',
      group: 'workspace',
      streaming: true,
      parametersSchema: { type: 'object', properties: { input: { type: 'string' } }, required: ['input'] },
      execute: async function* () {
        yield { phase: 'station_started', station: 'Implementer' };
        yield { phase: 'station_completed', station: 'Implementer' };
        yield { success: true, status: 'completed', output: 'done' };
      },
    };
    const { builder, discoveryService } = buildBuilder({
      file_read: makeDef('file_read'),
      create_task: streamingCreateTask,
    });
    discoveryService.execute = mock(async (name: string) => {
      if (name === 'create_task') return streamingCreateTask.execute();
      return { ok: name };
    });

    const tools = (await builder.build(['file_read', 'create_task'], [])) as any;

    const streamResult = tools.execute_tools.execute({ name: 'create_task', args: { input: 'go' } });
    expect(isAsyncIterable(streamResult)).toBe(true);
    const chunks: unknown[] = [];
    for await (const chunk of streamResult as AsyncIterable<unknown>) {
      chunks.push(chunk);
    }
    expect(chunks).toEqual([
      { phase: 'station_started', station: 'Implementer' },
      { phase: 'station_completed', station: 'Implementer' },
      { success: true, status: 'completed', output: 'done' },
    ]);

    const normalResult = tools.execute_tools.execute({ name: 'file_read', args: {} });
    expect(isAsyncIterable(normalResult)).toBe(false);
    expect(await normalResult).toEqual({ ok: 'file_read' });
  });

  it('invokes wrapNestedToolExecute for nested code_mode calls (supporting input patching and blocking) without affecting single-tool execute_tools calls', async () => {
    const wrappedCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
    const { builder, discoveryService } = buildBuilder();
    discoveryService.execute = mock(async (name: string, args: Record<string, unknown>) => ({ executed: name, args }));

    const tools = (await builder.build(['file_read', 'run_shell'], [], {
      wrapNestedToolExecute: async (name, args, execute) => {
        wrappedCalls.push({ name, args });
        if (name === 'run_shell') {
          return { success: false, code: 'HOOK_BLOCKED', error: 'blocked by nested wrapper' };
        }
        return execute({ ...args, injected: true });
      },
    })) as any;

    const single = await tools.execute_tools.execute({ name: 'file_read', args: { path: 'direct.ts' } });
    expect(single).toEqual({ executed: 'file_read', args: { path: 'direct.ts' } });
    expect(wrappedCalls).toEqual([]);

    const { final } = await collectCodeModeStream(
      tools.execute_tools.execute({
        code_mode: true,
        code: [
          'const read = await tools.file_read({ path: "nested.ts" });',
          'let shellErr = null;',
          'try { await tools.run_shell({ command: "rm -rf /" }); } catch (e) { shellErr = (e as Error).message; }',
          'return { read, shellErr };',
        ].join('\n'),
      }),
    );

    expect(wrappedCalls).toEqual([
      { name: 'file_read', args: { path: 'nested.ts' } },
      { name: 'run_shell', args: { command: 'rm -rf /' } },
    ]);
    expect(final).toEqual({
      read: { executed: 'file_read', args: { path: 'nested.ts', injected: true } },
      shellErr: '[HOOK_BLOCKED] blocked by nested wrapper',
    });
  });

  it('executes send_task cleanly through both execute_tools single-tool mode and code_mode when registered as a custom runtime tool', async () => {
    const captured: Array<Record<string, unknown>> = [];
    const sendTaskDef = {
      name: 'send_task',
      description: 'Route work to the next station',
      group: 'agency-runtime',
      parametersSchema: {
        type: 'object',
        properties: { instruction: { type: 'string' }, targetStepId: { type: 'string' } },
        required: ['instruction', 'targetStepId'],
      },
      execute: async (args: Record<string, unknown>) => {
        captured.push(args);
        return { success: true, targetStepId: args.targetStepId };
      },
    };
    const { builder, discoveryService } = buildBuilder({ send_task: sendTaskDef });
    discoveryService.execute = mock(async (name: string, args: Record<string, unknown>, _p: any, _s: any, _r: any, ctx: any) => {
      const def = ctx?.customTools?.get(name);
      return def ? def.execute(args) : { success: false, error: `Tool "${name}" not found` };
    });

    const tools = (await builder.build(['file_read', 'send_task'], [], {
      customTools: new Map([['send_task', sendTaskDef as any]]),
    })) as any;

    const single = await tools.execute_tools.execute({
      name: 'send_task',
      args: { instruction: 'Next via single-tool', targetStepId: 'Implementador' },
    });
    expect(single).toEqual({ success: true, targetStepId: 'Implementador' });

    const { final } = await collectCodeModeStream(
      tools.execute_tools.execute({
        code_mode: true,
        code: 'return await tools.send_task({ instruction: "Next via code_mode", targetStepId: "Reviewer" });',
      }),
    );
    expect(final).toEqual({ success: true, targetStepId: 'Reviewer' });
    expect(captured).toEqual([
      { instruction: 'Next via single-tool', targetStepId: 'Implementador' },
      { instruction: 'Next via code_mode', targetStepId: 'Reviewer' },
    ]);
  });
});
