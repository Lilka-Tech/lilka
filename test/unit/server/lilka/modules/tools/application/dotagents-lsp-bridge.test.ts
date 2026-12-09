import { expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DotAgentsToolLoaderService } from '@/server/lilka/tools/application/services/dotagents-tool-loader.service';
import { DotAgentsScriptRunnerService } from '@/server/lilka/tools/application/services/dotagents-script-runner.service';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { DOTAGENTS_SCRIPT_TOOLS } from '@/server/lilka/tools/outbound/seed/dotagents-script-tools.seed';

const logger = { info() {}, warn() {} } as never;

it('runs an lsp bridge tool through the exposed session capability', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-lsp-bridge-'));
  try {
    const seed = DOTAGENTS_SCRIPT_TOOLS.find((tool) => tool.slug === 'lsp_get_definition')!;
    const sourceFiles = { 'lsp_get_definition.ts': seed.source, ...(seed.extraFiles ?? {}) };
    await mkdir(join(directory, 'tools', 'lsp'), { recursive: true });
    for (const [name, content] of Object.entries(sourceFiles)) await writeFile(join(directory, 'tools', 'lsp', name), content);
    const target = join(directory, 'sample.ts');
    await writeFile(target, 'export const value = 1;\n');

    const sent: unknown[] = [];
    const session = {
      send: (message: unknown) => sent.push(message),
      close: () => {},
      stream: (async function* () {
        yield { payload: { id: 1 } };
        yield { payload: { id: 2, result: [{ uri: 'file:///sample.ts', range: { start: { line: 0, character: 0 }, end: { line: 0, character: 6 } } }] } };
      })(),
    };
    const registered = new Map<string, ToolDefinition>();
    const registry = {
      get: (name: string) => registered.get(name),
      register: (name: string, definition: ToolDefinition) => registered.set(name, definition),
    } as never;
    const files = {
      list: async () => ({
        tools: [
          {
            slug: seed.slug,
            packSlug: seed.packSlug,
            scope: 'user',
            projectId: null,
            scopeRoot: directory,
            definition: { kind: 'script', ...seed.definition },
            sourceFiles,
          },
        ],
        packs: [],
      }),
      projectWorkspaceRoot: async () => directory,
    } as never;
    const capabilities = {
      build: () => ({
        workspace: { validateRead: async (path: string) => path },
        lsp: {
          subscribe: async function* () {},
          createSession: async () => session,
        },
      }),
    } as never;

    await new DotAgentsToolLoaderService(logger, files, new DotAgentsScriptRunnerService(), registry, capabilities).loadUserScriptTools();

    const result = await registered.get('lsp_get_definition')!.execute!({ filePath: target, line: 0, character: 5 });
    expect(JSON.parse(String(result))[0].uri).toBe('file:///sample.ts');
    const methods = sent.map((message) => (message as { method?: string }).method).filter(Boolean);
    expect(methods).toEqual(['initialized', 'textDocument/didOpen', 'textDocument/definition']);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 60_000);
