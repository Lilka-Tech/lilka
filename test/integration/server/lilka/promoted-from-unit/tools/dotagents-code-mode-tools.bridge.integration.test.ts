import { describe, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CodeModeRunnerService } from '@/server/lilka/tools/application/services/code-mode-runner.service';
import { DotAgentsCodeModeCapabilityService } from '@/server/lilka/tools/application/services/dotagents-code-mode-capability.service';
import { DotAgentsScriptRunnerService } from '@/server/lilka/tools/application/services/dotagents-script-runner.service';
import { DotAgentsToolFilesService } from '@/server/lilka/tools/application/services/dotagents-tool-files.service';
import { DotAgentsToolLoaderService } from '@/server/lilka/tools/application/services/dotagents-tool-loader.service';
import type { ToolDefinition, ToolExecutionScope } from '@/server/lilka/tools/domain/types/tool.types';
import { DOTAGENTS_SCRIPT_TOOLS, renderDefinedToolSource } from '@/server/lilka/tools/outbound/seed/dotagents-script-tools.seed';
import { DotAgentsSdkSyncService } from '@/server/shared/dotagents';

const logger = { info() {}, warn() {} } as never;
const executeSeed = DOTAGENTS_SCRIPT_TOOLS.find((tool) => tool.packSlug === 'code_mode' && tool.slug === 'execute')!;

async function loadExecuteTool() {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-code-mode-bridge-'));
  const previousHome = process.env.LILKA_AGENTS_HOME;
  process.env.LILKA_AGENTS_HOME = directory;
  const sdkSync = new DotAgentsSdkSyncService();
  await sdkSync.syncUserSdk(directory);

  const files = new DotAgentsToolFilesService({ getRepository: () => ({ findOneBy: async () => null }) } as never, { values: () => [] } as never, sdkSync);
  await files.saveToolSource({
    scope: 'user',
    projectId: null,
    packSlug: 'code_mode',
    slug: executeSeed.slug,
    source: renderDefinedToolSource(executeSeed),
  });

  const registered = new Map<string, ToolDefinition>();
  const registry = {
    get: (name: string) => registered.get(name),
    register: (name: string, definition: ToolDefinition) => registered.set(name, definition),
  } as never;
  const capability = new DotAgentsCodeModeCapabilityService(new CodeModeRunnerService());
  const capabilities = {
    build: (granted: string[], scope?: ToolExecutionScope) => (granted.includes('code_mode') ? { code_mode: capability.build(scope) } : {}),
  };

  const loaded = await new DotAgentsToolLoaderService(
    logger,
    files,
    new DotAgentsScriptRunnerService(),
    registry,
    capabilities as never,
    undefined,
    sdkSync,
  ).loadUserScriptTools();
  expect(loaded.loaded).toEqual(['execute']);
  return {
    cleanup: async () => {
      if (previousHome === undefined) delete process.env.LILKA_AGENTS_HOME;
      else process.env.LILKA_AGENTS_HOME = previousHome;
      await rm(directory, { recursive: true, force: true });
    },
    execute: registered.get('execute')!.execute!,
  };
}

async function collect(stream: AsyncIterable<unknown>) {
  const events: Array<Record<string, unknown>> = [];
  let final: unknown;
  for await (const item of stream) {
    if (item && typeof item === 'object' && 'codeModeEvent' in item) events.push((item as { codeModeEvent: Record<string, unknown> }).codeModeEvent);
    else final = item;
  }
  return { events, final };
}

describe('DotAgents code-mode bridge pack', () => {
  it('runs code that calls tools and tags nested events with the parent call', async () => {
    const { cleanup, execute } = await loadExecuteTool();
    try {
      const calls: Array<[string, Record<string, unknown>]> = [];
      const { events, final } = await collect(
        execute({ code: 'const first = await tools.echo({ value: 2 });\nconst second = await tools.echo({ value: 3 });\nreturn first + second;' }, undefined, {
          codeMode: {
            parentToolCallId: 'parent-1',
            dispatch: async (name, args) => {
              calls.push([name, args]);
              return Number(args.value) * 10;
            },
          },
        }) as AsyncIterable<unknown>,
      );

      expect(calls).toEqual([
        ['echo', { value: 2 }],
        ['echo', { value: 3 }],
      ]);
      expect(final).toBe(50);
      expect(events.filter((event) => event.type === 'code-mode-tool-call')).toHaveLength(2);
      expect(events.filter((event) => event.type === 'code-mode-tool-result')).toHaveLength(2);
      expect(events.every((event) => event.parentToolCallId === 'parent-1')).toBe(true);
    } finally {
      await cleanup();
    }
  }, 20_000);

  it('fails cleanly when code mode has no dispatcher', async () => {
    const { cleanup, execute } = await loadExecuteTool();
    try {
      await expect(collect(execute({ code: 'return 1;' }, undefined, {}) as AsyncIterable<unknown>)).rejects.toThrow(/unavailable/);
    } finally {
      await cleanup();
    }
  }, 20_000);
});
