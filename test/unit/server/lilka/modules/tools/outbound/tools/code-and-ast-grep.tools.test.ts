import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GrepFileSearchAdapter } from '@/server/lilka/filesystem/outbound/adapters/grep-file-search.adapter';
import { FileSearchMapper } from '@/server/lilka/filesystem/outbound/mappers/file-search.mapper';
import { CodeModeRunnerService } from '@/server/lilka/tools/application/services/code-mode-runner.service';
import { AstGrepToolsProvider } from '@/server/lilka/tools/outbound/tools/system/code/ast-grep.tools';
import { CodeToolsProvider } from '@/server/lilka/tools/outbound/tools/system/code/code.tools';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';

const noopLogger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} } as never;

describe('CodeToolsProvider (file_edit_range & grep_search)', () => {
  let workspace: string;
  let codeTools: ReturnType<CodeToolsProvider['build']>;

  beforeEach(async () => {
    workspace = await mkdtemp(join(tmpdir(), 'lilka-code-tools-unit-'));
    const fileValidator = new FileValidationService(noopLogger);
    const fileSearch = new GrepFileSearchAdapter(noopLogger, fileValidator, new FileSearchMapper());
    codeTools = new CodeToolsProvider(fileValidator, fileSearch, {} as never).build();
  });

  afterEach(async () => {
    await rm(workspace, { recursive: true, force: true });
  });

  it('marks read-only code tools explicitly while keeping file_edit_range writable', () => {
    expect(codeTools.grep_search.readOnly).toBe(true);
    expect(codeTools.project_structure.readOnly).toBe(true);
    expect(codeTools.extract_symbols.readOnly).toBe(true);
    expect(codeTools.class_diagram.readOnly).toBe(true);
    expect(codeTools.file_edit_range.readOnly).toBeUndefined();
  });

  it('validates that startLine and endLine are finite positive integers with startLine <= endLine', async () => {
    await writeFile(join(workspace, 'file.ts'), 'line1\nline2\nline3\n', 'utf8');
    const scope = { workspacePath: workspace };

    for (const [startLine, endLine] of [
      [0, 1],
      [-1, 2],
      [1.5, 2],
      [1, 2.5],
      [Number.NaN, 2],
      [1, Number.POSITIVE_INFINITY],
      [3, 2],
      [10, 10],
    ]) {
      await expect(codeTools.file_edit_range.execute?.({ path: 'file.ts', startLine, endLine, content: 'x' }, undefined, scope)).rejects.toThrow(
        /Invalid line range/,
      );
    }
  });

  it('deletes the specified line range cleanly when content is "" without inserting a blank line and returns a numbered snippet', async () => {
    const scope = { workspacePath: workspace };
    await writeFile(join(workspace, 'middle.txt'), 'line1\nline2\nline3\nline4', 'utf8');
    const res = (await codeTools.file_edit_range.execute?.({ path: 'middle.txt', startLine: 2, endLine: 3, content: '' }, undefined, scope)) as string;
    expect(res).toContain('Successfully deleted lines 2 to 3');
    expect(res).toContain('1| line1');
    expect(res).toContain('2| line4');
    expect(await readFile(join(workspace, 'middle.txt'), 'utf8')).toBe('line1\nline4');

    await writeFile(join(workspace, 'trailing.txt'), 'a\nb\nc\n', 'utf8');
    await codeTools.file_edit_range.execute?.({ path: 'trailing.txt', startLine: 2, endLine: 2, content: '' }, undefined, scope);
    expect(await readFile(join(workspace, 'trailing.txt'), 'utf8')).toBe('a\nc\n');

    await writeFile(join(workspace, 'first.txt'), 'first\nsecond', 'utf8');
    await codeTools.file_edit_range.execute?.({ path: 'first.txt', startLine: 1, endLine: 1, content: '' }, undefined, scope);
    expect(await readFile(join(workspace, 'first.txt'), 'utf8')).toBe('second');
  });

  it('validates expectedFirstLine before writing and returns a 3-line numbered context snippet on success', async () => {
    const scope = { workspacePath: workspace };
    const initial = ['l1', 'l2', 'l3', '  const target = 1;', 'l5', 'l6', 'l7', 'l8', 'l9'].join('\n');
    await writeFile(join(workspace, 'guarded.ts'), initial, 'utf8');

    await expect(
      codeTools.file_edit_range.execute?.(
        { path: 'guarded.ts', startLine: 4, endLine: 4, content: '  const target = 2;', expectedFirstLine: 'const wrong = 1;' },
        undefined,
        scope,
      ),
    ).rejects.toThrow(/expectedFirstLine mismatch at line 4[\s\S]*4\| {3}const target = 1;/);

    // File must remain untouched on mismatch.
    expect(await readFile(join(workspace, 'guarded.ts'), 'utf8')).toBe(initial);

    // Matching trimmed expectedFirstLine succeeds and returns 3 lines of context before and after.
    const ok = (await codeTools.file_edit_range.execute?.(
      { path: 'guarded.ts', startLine: 4, endLine: 4, content: '  const target = 2;', expectedFirstLine: 'const target = 1;' },
      undefined,
      scope,
    )) as string;
    expect(ok).toContain('Successfully replaced lines 4 to 4 in guarded.ts.');
    expect(ok).toContain('1| l1');
    expect(ok).toContain('4|   const target = 2;');
    expect(ok).toContain('7| l7');
    expect(ok).not.toContain('8| l8');
  });

  it('accepts path as an alias for dirPath and respects .gitignore by default unless includeIgnored is true', async () => {
    await mkdir(join(workspace, 'src'), { recursive: true });
    await mkdir(join(workspace, 'dist'), { recursive: true });
    await writeFile(join(workspace, '.gitignore'), 'dist/\n*.generated.ts\n', 'utf8');
    await writeFile(join(workspace, 'src', 'app.ts'), 'export const needle = "visible";\n', 'utf8');
    await writeFile(join(workspace, 'src', 'out.generated.ts'), 'export const needle = "ignored-file";\n', 'utf8');
    await writeFile(join(workspace, 'dist', 'bundle.js'), 'const needle = "ignored-dir";\n', 'utf8');

    const scope = { workspacePath: workspace };
    const defaultHit = (await codeTools.grep_search.execute?.({ query: 'needle' }, undefined, scope)) as string;
    expect(defaultHit).toContain('src/app.ts');
    expect(defaultHit).not.toContain('out.generated.ts');
    expect(defaultHit).not.toContain('dist/bundle.js');

    const pathAliasHit = (await codeTools.grep_search.execute?.({ query: 'needle', path: 'src' }, undefined, scope)) as string;
    expect(pathAliasHit).toContain('app.ts');
    expect(pathAliasHit).not.toContain('out.generated.ts');

    const withIgnored = (await codeTools.grep_search.execute?.({ query: 'needle', includeIgnored: true }, undefined, scope)) as string;
    expect(withIgnored).toContain('src/app.ts');
    expect(withIgnored).toContain('out.generated.ts');
    expect(withIgnored).toContain('dist/bundle.js');
  });

  it('bounds grep_search results with maxResults, truncates lines >300 chars, and supports glob, contextLines, files_only, and count modes', async () => {
    await mkdir(join(workspace, 'src'), { recursive: true });
    const manyMatches = Array.from({ length: 75 }, (_, i) => `const hit_${i + 1} = "MATCH_TOKEN";`).join('\n');
    await writeFile(join(workspace, 'src', 'many.ts'), `${manyMatches}\n`, 'utf8');
    await writeFile(join(workspace, 'src', 'minified.js'), `const prefix = "MATCH_TOKEN"; ${'x'.repeat(600)} const tail = 1;\n`, 'utf8');
    await writeFile(
      join(workspace, 'src', 'context.ts'),
      'before_a\nconst hit = "CTX_MARKER";\nafter_b\nspacer1\nspacer2\nbefore_c\nconst hit2 = "CTX_MARKER";\nafter_d\n',
      'utf8',
    );

    const scope = { workspacePath: workspace };

    // Default maxResults caps at 50 matches
    const defaultCapped = (await codeTools.grep_search.execute?.({ query: 'MATCH_TOKEN', glob: '*.ts' }, undefined, scope)) as string;
    const defaultLines = defaultCapped.split('\n');
    expect(defaultLines.filter((l) => l.includes('MATCH_TOKEN'))).toHaveLength(50);
    expect(defaultCapped).toContain('truncated: showing 50 of 75 matches');
    expect(defaultCapped).not.toContain('minified.js');

    // Individual lines > 300 chars are truncated cleanly
    const minifiedHit = (await codeTools.grep_search.execute?.({ query: 'MATCH_TOKEN', glob: '*.js' }, undefined, scope)) as string;
    expect(minifiedHit).toContain('minified.js:1:');
    expect(minifiedHit).toContain('[truncated,');
    expect(minifiedHit.length).toBeLessThan(450);

    // mode: files_only
    const filesOnly = (await codeTools.grep_search.execute?.({ query: 'MATCH_TOKEN', mode: 'files_only' }, undefined, scope)) as string;
    expect(filesOnly).toContain('many.ts');
    expect(filesOnly).toContain('minified.js');
    expect(filesOnly).not.toContain('const hit_1');

    // mode: count
    const counts = (await codeTools.grep_search.execute?.({ query: 'MATCH_TOKEN', mode: 'count' }, undefined, scope)) as string;
    expect(counts).toMatch(/many\.ts: 75/);
    expect(counts).toMatch(/minified\.js: 1/);

    // contextLines with maxResults
    const withCtx = (await codeTools.grep_search.execute?.({ query: 'CTX_MARKER', contextLines: 1, maxResults: 1 }, undefined, scope)) as string;
    expect(withCtx).toContain('before_a');
    expect(withCtx).toContain('CTX_MARKER');
    expect(withCtx).toContain('after_b');
    expect(withCtx).not.toContain('hit2');
    expect(withCtx).toContain('truncated: showing 1 of 2 matches');

    // Invalid mode rejected
    await expect(codeTools.grep_search.execute?.({ query: 'CTX_MARKER', mode: 'invalid' as never }, undefined, scope)).rejects.toThrow(
      /Invalid grep_search mode/,
    );
  });

  it('auto-retries invalid regex patterns (rg exit 2 regex parse error) with --fixed-strings and prepends a filename-glob hint', async () => {
    await mkdir(join(workspace, 'src'), { recursive: true });
    await writeFile(join(workspace, 'src', 'config.ts'), 'export const testGlob = "*.test.ts";\n', 'utf8');
    const scope = { workspacePath: workspace };

    const matched = (await codeTools.grep_search.execute?.({ query: '*.test.ts' }, undefined, scope)) as string;
    expect(matched).toContain('[Note: invalid regex pattern auto-retried as literal text; for filename globs use file_find({ pattern }) or pass glob]');
    expect(matched).toContain('config.ts:1: export const testGlob = "*.test.ts";');

    const noHit = (await codeTools.grep_search.execute?.({ query: '*.missing.ts' }, undefined, scope)) as string;
    expect(noHit).toBe(
      '[Note: invalid regex pattern auto-retried as literal text; for filename globs use file_find({ pattern }) or pass glob]\nNo results found.',
    );

    const spy = spyOn(ExecHelper, 'execFile').mockImplementation(async () => ({
      stdout: '',
      stderr: 'rg: IO error reading directory',
      exitCode: 2,
      signal: null,
    }));
    try {
      await expect(codeTools.grep_search.execute?.({ query: 'needle' }, undefined, scope)).rejects.toThrow(/grep_search failed: rg: IO error/);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('AstGrepToolsProvider (structured errors / caching / untracked diffs)', () => {
  let workspace: string;
  let astTools: ReturnType<AstGrepToolsProvider['build']>;

  beforeEach(async () => {
    AstGrepToolsProvider.resetAvailabilityCache();
    workspace = await mkdtemp(join(tmpdir(), 'lilka-ast-grep-unit-'));
    await writeFile(join(workspace, 'sample.ts'), 'console.log("hi");\n', 'utf8');
    const fileValidator = new FileValidationService(noopLogger);
    astTools = new AstGrepToolsProvider(fileValidator).build();
  });

  afterEach(async () => {
    AstGrepToolsProvider.resetAvailabilityCache();
    await rm(workspace, { recursive: true, force: true });
  });

  it('marks ast_grep as readOnly and keeps ast_edit writable', () => {
    expect(astTools.ast_grep.readOnly).toBe(true);
    expect(astTools.ast_edit.readOnly).toBeUndefined();
  });

  it('throws an Error instead of returning "Error: ..." when sg is not installed', async () => {
    const spy = spyOn(ExecHelper, 'execFile').mockImplementation(async () => {
      const err = new Error('spawn sg ENOENT') as NodeJS.ErrnoException;
      err.code = 'ENOENT';
      throw err;
    });
    const scope = { workspacePath: workspace };
    try {
      await expect(astTools.ast_grep.execute?.({ pattern: 'console.log($A)', path: 'sample.ts' }, undefined, scope)).rejects.toThrow(/not installed/i);
      await expect(
        astTools.ast_edit.execute?.({ pattern: 'console.log($A)', replacement: 'console.error($A)', path: 'sample.ts', dryRun: true }, undefined, scope),
      ).rejects.toThrow(/not installed/i);
    } finally {
      spy.mockRestore();
    }
  });

  function mockSgExecResult(command: string, args: readonly string[] = []) {
    if (command !== 'sg') return { stdout: '', stderr: '', exitCode: 1, signal: null };
    if (args[0] === '--version') return { stdout: 'ast-grep 0.30.0\n', stderr: '', exitCode: 0, signal: null };
    if (args.includes('bad-pattern')) return { stdout: '', stderr: 'invalid pattern syntax', exitCode: 2, signal: null };
    if (args.includes('corrupt-json')) return { stdout: '{not-json', stderr: '', exitCode: 0, signal: null };
    if (args.includes('--rewrite')) {
      return {
        stdout: JSON.stringify([{ file: 'sample.ts', range: { start: { line: 0 } }, text: 'console.log("hi")', replacement: 'console.error("hi")' }]),
        stderr: '',
        exitCode: 0,
        signal: null,
      };
    }
    return { stdout: '', stderr: '', exitCode: 1, signal: null };
  }

  it('caches sg --version availability probe once per process across repeated ast_grep and ast_edit calls', async () => {
    let versionProbes = 0;
    const spy = spyOn(ExecHelper, 'execFile').mockImplementation(async (command, args = []) => {
      if (command === 'sg' && args[0] === '--version') {
        versionProbes += 1;
      }
      return mockSgExecResult(command, args);
    });
    const scope = { workspacePath: workspace };

    try {
      await astTools.ast_grep.execute?.({ pattern: 'none($A)', path: 'sample.ts' }, undefined, scope);
      await astTools.ast_edit.execute?.({ pattern: 'console.log($A)', replacement: 'console.error($A)', path: 'sample.ts', dryRun: true }, undefined, scope);
      await astTools.ast_grep.execute?.({ pattern: 'none($A)', path: 'sample.ts' }, undefined, scope);
      expect(versionProbes).toBe(1);
    } finally {
      spy.mockRestore();
    }
  });

  it('generates a unified diff preview for untracked files when git diff returns nothing after ast_edit apply', async () => {
    execFileSync('git', ['init', workspace]);
    execFileSync('git', ['-C', workspace, 'config', 'user.email', 'qa@example.com']);
    execFileSync('git', ['-C', workspace, 'config', 'user.name', 'QA']);
    execFileSync('git', ['-C', workspace, 'config', 'commit.gpgsign', 'false']);
    await writeFile(join(workspace, 'tracked.ts'), 'export const tracked = 1;\n', 'utf8');
    execFileSync('git', ['-C', workspace, 'add', 'tracked.ts']);
    execFileSync('git', ['-C', workspace, 'commit', '-m', 'init']);

    const untrackedPath = join(workspace, 'untracked.ts');
    await writeFile(untrackedPath, 'const a = 1;\nconsole.log("old");\nconst b = 2;\n', 'utf8');

    const realExecFile = ExecHelper.execFile;
    const spy = spyOn(ExecHelper, 'execFile').mockImplementation(async (command, args = [], options) => {
      if (command === 'sg' && args[0] === '--version') {
        return { stdout: 'ast-grep 0.30.0\n', stderr: '', exitCode: 0, signal: null };
      }
      if (command === 'sg' && args.includes('--update-all')) {
        // Simulate sg updating the untracked file in place with empty stdout.
        await writeFile(untrackedPath, 'const a = 1;\nconsole.error("new");\nconst b = 2;\n', 'utf8');
        return { stdout: '', stderr: '', exitCode: 0, signal: null };
      }
      return realExecFile(command, args, options);
    });

    const scope = { workspacePath: workspace };
    try {
      // Single untracked file target
      const diff = (await astTools.ast_edit.execute?.(
        { pattern: 'console.log($A)', replacement: 'console.error($A)', path: 'untracked.ts', dryRun: false },
        undefined,
        scope,
      )) as string;
      expect(diff).toContain('--- a/untracked.ts');
      expect(diff).toContain('+++ b/untracked.ts');
      expect(diff).toContain('-console.log("old");');
      expect(diff).toContain('+console.error("new");');

      // Reset untracked file and test directory target containing the untracked file
      await writeFile(untrackedPath, 'const a = 1;\nconsole.log("old");\nconst b = 2;\n', 'utf8');
      const dirDiff = (await astTools.ast_edit.execute?.(
        { pattern: 'console.log($A)', replacement: 'console.error($A)', path: '.', dryRun: false },
        undefined,
        scope,
      )) as string;
      expect(dirDiff).toContain('--- a/untracked.ts');
      expect(dirDiff).toContain('-console.log("old");');
      expect(dirDiff).toContain('+console.error("new");');
    } finally {
      spy.mockRestore();
    }
  });

  it('throws on sg execution failure and malformed JSON, and formats dry-run and no-match outputs', async () => {
    const spy = spyOn(ExecHelper, 'execFile').mockImplementation(async (command, args) => mockSgExecResult(command, args));
    const scope = { workspacePath: workspace };
    const astGrep = astTools.ast_grep.execute!;
    const astEdit = astTools.ast_edit.execute!;

    try {
      await expect(astGrep({ pattern: 'bad-pattern', path: 'sample.ts' }, undefined, scope)).rejects.toThrow(/invalid pattern syntax/);
      await expect(astGrep({ pattern: 'corrupt-json', path: 'sample.ts' }, undefined, scope)).rejects.toThrow(/Failed to parse ast-grep JSON/);
      await expect(astEdit({ pattern: 'bad-pattern', replacement: 'x', path: 'sample.ts', dryRun: false }, undefined, scope)).rejects.toThrow(
        /invalid pattern syntax/,
      );

      const preview = (await astEdit(
        { pattern: 'console.log($A)', replacement: 'console.error($A)', path: 'sample.ts', dryRun: true },
        undefined,
        scope,
      )) as string;
      expect(preview).toContain('- console.log("hi")');
      expect(preview).toContain('+ console.error("hi")');

      const noMatch = await astGrep({ pattern: 'none($A)', path: 'sample.ts' }, undefined, scope);
      expect(noMatch).toBe('No matches found.');
    } finally {
      spy.mockRestore();
    }
  });

  it('surfaces ast_edit rejection cleanly in Code Mode', async () => {
    const spy = spyOn(ExecHelper, 'execFile').mockImplementation(async (command, args) => mockSgExecResult(command, args));
    const scope = { workspacePath: workspace };
    const astEdit = astTools.ast_edit.execute!;

    try {
      const runner = new CodeModeRunnerService();
      let final: unknown;
      for await (const item of runner.run({
        code: "try {\n  await tools.ast_edit({ pattern: 'bad-pattern', replacement: 'x', path: 'sample.ts', dryRun: false });\n  return 'unexpected-success';\n} catch (e) {\n  return 'rejected: ' + (e as Error).message;\n}",
        dispatch: async (_name, args) => astEdit(args, undefined, scope),
      })) {
        if (!(item && typeof item === 'object' && 'codeModeEvent' in item)) final = item;
      }
      expect(String(final)).toContain('rejected:');
      expect(String(final)).toContain('invalid pattern syntax');
    } finally {
      spy.mockRestore();
    }
  });
});
