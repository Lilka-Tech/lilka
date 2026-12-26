import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { exec } from 'node:child_process';
import * as fs from 'node:fs/promises';
import { promisify } from 'node:util';
import { DotAgentsToolLoaderService } from '@/server/lilka/tools/application/services/dotagents-tool-loader.service';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter } from '@/server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { DotAgentsScriptToolsSeed } from '@/server/lilka/tools/outbound/seed/dotagents-script-tools.seed';
import { LilkaToolsOrchestrator } from '@/server/lilka/tools/outbound/tools/lilka-orchestrator';
import { createLilkaAppHarness, type LilkaAppHarness } from '../../../../harnesses/lilka-server.harness';

const execAsync = promisify(exec);

describe('Code tools integration (ast, file-edit, grep, lsp, project-structure)', () => {
  let harness: LilkaAppHarness<false, false>;
  let toolRegistry: ToolRegistryAdapter;
  let fixturesDir: string;
  let hasSg = false;

  function getTool(name: string): ToolDefinition {
    const tool = toolRegistry.get(name);
    if (!tool) throw new Error(`Tool ${name} not found`);
    return tool;
  }

  beforeAll(async () => {
    harness = await createLilkaAppHarness({
      skipSeeds: true,
      listen: false,
      prefix: 'lilka-code-tools',
    });
    harness.app.get(LilkaToolsOrchestrator).registerAll();
    await harness.app.get(DotAgentsScriptToolsSeed).runBootstrap();
    await harness.app.get(DotAgentsToolLoaderService).loadUserScriptTools();
    toolRegistry = harness.app.get(ToolRegistryAdapter);
    fixturesDir = harness.workspace.mkdir('code-fixtures');
    try {
      await execAsync('which sg');
      hasSg = true;
    } catch {}
  }, 60_000);

  afterAll(async () => {
    await harness?.close();
  });

  it('ast_grep finds AST matches or rejects cleanly when sg is missing', async () => {
    harness.workspace.writeFile('code-fixtures/ast.ts', 'function foo() { console.log("hello"); }\nfoo();');
    const tool = getTool('ast_grep');
    if (hasSg) {
      const result = await tool.execute({ pattern: 'console.log($A)', path: fixturesDir });
      expect(typeof result).toBe('string');
      expect(result).toContain('console.log("hello")');
    } else {
      await expect(tool.execute({ pattern: 'console.log($A)', path: fixturesDir })).rejects.toThrow(/not installed/i);
    }
  });

  it('ast_edit performs dry-run and real AST replacements (or rejects cleanly when sg is missing)', async () => {
    const fixturePath = harness.workspace.writeFile('code-fixtures/edit-ast.ts', 'console.log("test");');
    const tool = getTool('ast_edit');
    if (hasSg) {
      const dryResult = await tool.execute({ pattern: 'console.log($A)', replacement: 'console.error($A)', path: fixturePath, dryRun: true });
      expect(typeof dryResult).toBe('string');
      expect(dryResult).toContain('- console.log("test");');
      expect(dryResult).toContain('+ console.error("test");');

      await tool.execute({ pattern: 'console.log($A)', replacement: 'console.error($A)', path: fixturePath, dryRun: false });
      const content = await fs.readFile(fixturePath, 'utf8');
      expect(content).toContain('console.error("test");');
    } else {
      await expect(tool.execute({ pattern: 'console.log($A)', replacement: 'console.error($A)', path: fixturePath, dryRun: true })).rejects.toThrow(
        /not installed/i,
      );
    }
  });

  it('file_edit_range replaces the exact requested line range in a file', async () => {
    const fixturePath = harness.workspace.writeFile('code-fixtures/edit-test.txt', 'line1\nline2\nline3\nline4');
    const tool = getTool('file_edit_range');
    const result = await tool.execute({ path: fixturePath, startLine: 2, endLine: 3, content: 'new-line2\nnew-line3' });
    expect(result).toContain('Successfully replaced');
    const content = await fs.readFile(fixturePath, 'utf8');
    expect(content).toBe('line1\nnew-line2\nnew-line3\nline4');
  });

  it('grep_search finds matching lines across files and reports no results for absent queries', async () => {
    harness.workspace.writeFile('code-fixtures/test1.txt', 'hello world\nthis is a test\nfindme here\nbye');
    harness.workspace.writeFile('code-fixtures/test2.ts', 'const a = "findme";\nconsole.log(a);');
    const tool = getTool('grep_search');

    const hit = await tool.execute({ query: 'findme', dirPath: fixturesDir });
    expect(typeof hit).toBe('string');
    expect(hit).toContain('test1.txt');
    expect(hit).toContain('test2.ts');
    expect(hit).toContain('findme');

    const miss = await tool.execute({ query: 'nonexistentstring123', dirPath: fixturesDir });
    expect(miss).toBe('No results found.');
  });

  it('project_structure returns directory tree entries', async () => {
    harness.workspace.writeFile('code-fixtures/src/main.ts', 'export const a = 1;');
    harness.workspace.writeFile('code-fixtures/src/utils.ts', 'export function util() {}');
    harness.workspace.writeFile('code-fixtures/README.md', '# Readme');
    const tool = getTool('project_structure');

    const result = await tool.execute({ path: fixturesDir });
    expect(typeof result).toBe('string');
    expect(result).toContain('src');
    expect(result).toContain('main.ts');
    expect(result).toContain('utils.ts');
    expect(result).toContain('README.md');
  });

  it('lsp_get_diagnostics and lsp_get_definition execute cleanly or tolerate missing LSP binary', async () => {
    const fixturePath = harness.workspace.writeFile('code-fixtures/lsp-test.ts', 'const x: number = "string";');

    for (const [name, args] of [
      ['lsp_get_diagnostics', { filePath: fixturePath, timeoutMs: 1000 }],
      ['lsp_get_definition', { filePath: fixturePath, line: 0, character: 6, timeoutMs: 1000 }],
    ] as const) {
      const tool = getTool(name);
      try {
        const result = await tool.execute(args);
        expect(typeof result === 'string' || (typeof result === 'object' && result !== null)).toBe(true);
      } catch (e: any) {
        if (e?.code !== 'ENOENT' && !String(e?.message ?? '').includes('ENOENT')) {
          throw e;
        }
      }
    }
  });
});
