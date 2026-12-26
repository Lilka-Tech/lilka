import { afterAll, afterEach, beforeAll, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import Ajv from 'ajv';
import { FILESYSTEM_SHARED, FILESYSTEM_TOOL_SPECS, type FileSystemToolSpec } from '@/server/lilka/tools/outbound/seed/dotagents-filesystem-tools.data';

type LoadedFsTool = {
  spec: FileSystemToolSpec;
  execute: (input: Record<string, unknown>, context: { projectRoot: string }) => Promise<string>;
};

const READ_ONLY_SLUGS = [
  'file_read',
  'file_read_range',
  'file_list',
  'dir_list',
  'file_find',
  'file_search',
  'file_stat',
  'file_line_count',
  'file_diff',
  'find_project_folders',
] as const;

const WRITABLE_SLUGS = [
  'file_write',
  'file_create',
  'file_append',
  'file_replace_text',
  'file_delete',
  'file_move',
  'file_rename',
  'file_copy',
  'dir_create',
] as const;

describe('Wave 1B — DotAgents filesystem ergonomics, readOnly metadata, and bounded search', () => {
  let moduleDir: string;
  let tools: Map<string, LoadedFsTool>;
  const tempDirs: string[] = [];

  beforeAll(async () => {
    moduleDir = await mkdtemp(join(tmpdir(), 'lilka-fs-ergonomics-mod-'));
    await writeFile(join(moduleDir, '_workspace.ts'), FILESYSTEM_SHARED, 'utf8');
    tools = new Map();
    const needed = ['file_read', 'file_read_range', 'file_replace_text', 'file_find', 'file_list', 'dir_list'];
    for (const slug of needed) {
      const spec = FILESYSTEM_TOOL_SPECS.find((item) => item.slug === slug);
      if (!spec) throw new Error(`Missing filesystem spec: ${slug}`);
      await writeFile(join(moduleDir, `${slug}.ts`), spec.source, 'utf8');
    }
    for (const slug of needed) {
      const spec = FILESYSTEM_TOOL_SPECS.find((item) => item.slug === slug)!;
      const mod = (await import(pathToFileURL(join(moduleDir, `${slug}.ts`)).href)) as {
        default: (input: Record<string, unknown>, context: { projectRoot: string }) => Promise<string>;
      };
      tools.set(slug, { spec, execute: mod.default });
    }
  });

  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      await rm(dir, { recursive: true, force: true });
    }
  });

  afterAll(async () => {
    await rm(moduleDir, { recursive: true, force: true });
  });

  async function createWorkspace(): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), 'lilka-fs-ergo-ws-'));
    tempDirs.push(dir);
    return dir;
  }

  it('marks all read-only specs with readOnly: true and bumps modified specs to expected seedVersions', () => {
    for (const slug of READ_ONLY_SLUGS) {
      const spec = FILESYSTEM_TOOL_SPECS.find((item) => item.slug === slug);
      expect(spec?.readOnly).toBe(true);
      expect(spec?.seedVersion).toBe(slug === 'file_read_range' ? 6 : 5);
    }
    for (const slug of WRITABLE_SLUGS) {
      const spec = FILESYSTEM_TOOL_SPECS.find((item) => item.slug === slug);
      expect(spec?.readOnly).toBeUndefined();
    }
    const replaceSpec = FILESYSTEM_TOOL_SPECS.find((item) => item.slug === 'file_replace_text');
    expect(replaceSpec?.seedVersion).toBe(6);
  });

  it('emits 1-based line numbers and compact headers in file_read and file_read_range, with lineNumbers opt-out', async () => {
    const ws = await createWorkspace();
    await writeFile(join(ws, 'notes.txt'), 'alpha\nbeta\ngamma\ndelta\n', 'utf8');
    await writeFile(join(ws, 'empty.txt'), '', 'utf8');

    const fileRead = tools.get('file_read')!;
    const fileReadRange = tools.get('file_read_range')!;

    const full = await fileRead.execute({ path: 'notes.txt' }, { projectRoot: ws });
    expect(full).toBe('[notes.txt: lines 1-4 of 4]\n1| alpha\n2| beta\n3| gamma\n4| delta');

    const noNums = await fileRead.execute({ path: 'notes.txt', lineNumbers: false }, { projectRoot: ws });
    expect(noNums).toBe('[notes.txt: lines 1-4 of 4]\nalpha\nbeta\ngamma\ndelta');

    const empty = await fileRead.execute({ path: 'empty.txt' }, { projectRoot: ws });
    expect(empty).toBe('[empty.txt: lines 0-0 of 0]');

    const range = await fileReadRange.execute({ path: 'notes.txt', startLine: 2, endLine: 99 }, { projectRoot: ws });
    expect(range).toBe('[notes.txt: lines 2-4 of 4]\n2| beta\n3| gamma\n4| delta');

    const rangeNoNums = await fileReadRange.execute({ path: 'notes.txt', start: 2, end: 3, lineNumbers: false }, { projectRoot: ws });
    expect(rangeNoNums).toBe('[notes.txt: lines 2-3 of 4]\nbeta\ngamma');

    // Omitting endLine/end defaults to startLine + 399 (clamped safely to file length)
    const rangeDefaultEndSmall = await fileReadRange.execute({ path: 'notes.txt', startLine: 2 }, { projectRoot: ws });
    expect(rangeDefaultEndSmall).toBe('[notes.txt: lines 2-4 of 4]\n2| beta\n3| gamma\n4| delta');

    const manyLines = Array.from({ length: 550 }, (_, i) => `row-${i + 1}`).join('\n');
    await writeFile(join(ws, 'long.txt'), `${manyLines}\n`, 'utf8');
    const rangeDefaultEndBig = await fileReadRange.execute({ path: 'long.txt', start: 10 }, { projectRoot: ws });
    expect(rangeDefaultEndBig).toContain('[long.txt: lines 10-409 of 550]');
    expect(rangeDefaultEndBig).toContain('10| row-10');
    expect(rangeDefaultEndBig).toContain('409| row-409');
    expect(rangeDefaultEndBig).not.toContain('410| row-410');

    await expect(fileReadRange.execute({ path: 'notes.txt', startLine: 4, endLine: 2 }, { projectRoot: ws })).rejects.toThrow(/Invalid line range/);
    await expect(fileReadRange.execute({ path: 'notes.txt' }, { projectRoot: ws })).rejects.toThrow(/Invalid line range/);
  });

  it('caps file_read at 400 lines / 32 KiB with continuation hint and supports startLine/endLine and offset/limit', async () => {
    const ws = await createWorkspace();
    const bigLines = Array.from({ length: 550 }, (_, i) => `row-${i + 1}`).join('\n');
    await writeFile(join(ws, 'big.txt'), `${bigLines}\n`, 'utf8');
    const wideLines = Array.from({ length: 80 }, (_, i) => `L${i + 1}-${'x'.repeat(1000)}`).join('\n');
    await writeFile(join(ws, 'wide.txt'), `${wideLines}\n`, 'utf8');
    await writeFile(join(ws, 'minified.js'), 'a'.repeat(50_000), 'utf8');

    const fileRead = tools.get('file_read')!;

    const firstPage = await fileRead.execute({ path: 'big.txt' }, { projectRoot: ws });
    expect(firstPage).toContain('[big.txt: lines 1-400 of 550]');
    expect(firstPage).toContain('1| row-1');
    expect(firstPage).toContain('400| row-400');
    expect(firstPage).not.toContain('401| row-401');
    expect(firstPage).toContain('150 more lines');
    expect(firstPage).toContain('startLine: 401');
    expect(firstPage).toContain('endLine: 801');

    const secondPage = await fileRead.execute({ path: 'big.txt', startLine: 401, endLine: 801 }, { projectRoot: ws });
    expect(secondPage).toContain('[big.txt: lines 401-550 of 550]');
    expect(secondPage).toContain('401| row-401');
    expect(secondPage).toContain('550| row-550');
    expect(secondPage).not.toContain('more lines');

    const offsetLimit = await fileRead.execute({ path: 'big.txt', offset: 10, limit: 3 }, { projectRoot: ws });
    expect(offsetLimit).toContain('[big.txt: lines 10-12 of 550]');
    expect(offsetLimit).toContain('10| row-10');
    expect(offsetLimit).toContain('12| row-12');
    expect(offsetLimit).toContain('538 more lines');

    // Byte cap (32 KiB) triggers before 400 lines on wide files
    const widePage = await fileRead.execute({ path: 'wide.txt' }, { projectRoot: ws });
    expect(Buffer.byteLength(widePage, 'utf8')).toBeLessThan(34 * 1024);
    expect(widePage).toContain('more lines');

    // Single >32 KiB line is safely truncated without crashing
    const minPage = await fileRead.execute({ path: 'minified.js' }, { projectRoot: ws });
    expect(minPage).toContain('[minified.js: lines 1-1 of 1]');
    expect(minPage).toContain('truncated at 32 KiB');
    expect(Buffer.byteLength(minPage, 'utf8')).toBeLessThan(34 * 1024);
  });

  it('defaults file_replace_text to replaceAll: false, reports line numbers on ambiguity, supports atomic edits, compact snippets, and nearest-match hints', async () => {
    const ws = await createWorkspace();
    const sample = ['line 1', 'const value = 1;', 'line 3', 'line 4', 'const value = 1;', 'line 6', 'line 7', 'const value = 1;', 'line 9'].join('\n');
    await writeFile(join(ws, 'code.ts'), `${sample}\n`, 'utf8');

    const replaceTool = tools.get('file_replace_text')!;

    // Default replaceAll is false -> throws with occurrence count and exact line numbers
    await expect(replaceTool.execute({ path: 'code.ts', search: 'const value = 1;', replace: 'const value = 2;' }, { projectRoot: ws })).rejects.toThrow(
      /Found 3 occurrences at lines 2, 5, 8/,
    );
    expect(await readFile(join(ws, 'code.ts'), 'utf8')).toBe(`${sample}\n`);

    // Explicit replaceAll: true replaces all 3 occurrences and returns compact numbered snippet (without echoing search text)
    const replacedAll = await replaceTool.execute(
      { path: 'code.ts', search: 'const value = 1;', replace: 'const value = 2;', replaceAll: true },
      { projectRoot: ws },
    );
    expect(replacedAll).toContain('Replaced 3 occurrence(s) in code.ts:');
    expect(replacedAll).toContain('2| const value = 2;');
    expect(replacedAll).not.toContain('of "const value = 1;"');

    // Atomic multi-hunk edits: if hunk 2 fails, hunk 1 MUST NOT be written to disk
    const multiInitial = ['header', '  function alpha() {', '    return 1;', '  }', 'middle', '  function beta() {', '    return 2;', '  }', 'footer'].join(
      '\n',
    );
    await writeFile(join(ws, 'multi.ts'), `${multiInitial}\n`, 'utf8');

    await expect(
      replaceTool.execute(
        {
          path: 'multi.ts',
          edits: [
            { search: 'return 1;', replace: 'return 10;' },
            { search: 'return 999;', replace: 'return 20;' },
          ],
        },
        { projectRoot: ws },
      ),
    ).rejects.toThrow(/Text to replace not found in multi\.ts/);
    expect(await readFile(join(ws, 'multi.ts'), 'utf8')).toBe(`${multiInitial}\n`);

    // Valid atomic multi-hunk edits apply both and return compact snippet
    const multiOk = await replaceTool.execute(
      {
        path: 'multi.ts',
        edits: [
          { search: 'return 1;', replace: 'return 10;' },
          { search: 'return 2;', replace: 'return 20;' },
        ],
      },
      { projectRoot: ws },
    );
    expect(multiOk).toContain('Replaced 2 occurrence(s) in multi.ts:');
    expect(multiOk).toContain('3|     return 10;');
    expect(multiOk).toContain('7|     return 20;');
    const multiDisk = await readFile(join(ws, 'multi.ts'), 'utf8');
    expect(multiDisk).toContain('return 10;');
    expect(multiDisk).toContain('return 20;');

    // Mismatch with whitespace/indentation drift returns closest match line + 3-line numbered snippet
    await expect(
      replaceTool.execute(
        {
          path: 'multi.ts',
          search: 'function beta() {\n  return 20;\n}',
          replace: 'function beta() {\n  return 30;\n}',
        },
        { projectRoot: ws },
      ),
    ).rejects.toThrow(/Text to replace not found in multi\.ts\. Closest match near line 6:[\s\S]*6\| {3}function beta\(\) \{/);

    // Schema enforces additionalProperties: false and anyOf([{ required: ['search', 'replace'] }, { required: ['edits'] }])
    const replaceSpec = FILESYSTEM_TOOL_SPECS.find((spec) => spec.slug === 'file_replace_text')!;
    expect(replaceSpec.parameters.additionalProperties).toBe(false);
    expect(replaceSpec.parameters.anyOf).toEqual([{ required: ['search', 'replace'] }, { required: ['edits'] }]);
    expect((replaceSpec.parameters.properties as any).edits.items.additionalProperties).toBe(false);

    const ajv = new Ajv({ allErrors: true, strict: false });
    const validate = ajv.compile(replaceSpec.parameters);
    expect(validate({ path: 'multi.ts' })).toBe(false);
    expect(validate({ path: 'multi.ts', search: 'a' })).toBe(false);
    expect(validate({ path: 'multi.ts', oldText: 'a', newText: 'b' })).toBe(false);
    expect(validate({ path: 'multi.ts', search: 'a', replace: 'b' })).toBe(true);
    expect(validate({ path: 'multi.ts', edits: [{ search: 'a', replace: 'b' }] })).toBe(true);

    await expect(replaceTool.execute({ path: 'multi.ts' }, { projectRoot: ws })).rejects.toThrow(/Expected \{ path, search, replace/);
  });

  it('supports real globs, substring fallback, .gitignore filtering, JS fallback, and 200-entry cap in file_find', async () => {
    const ws = await createWorkspace();
    await mkdir(join(ws, 'src', 'deep'), { recursive: true });
    await mkdir(join(ws, 'dist'), { recursive: true });
    await mkdir(join(ws, 'build'), { recursive: true });
    await writeFile(join(ws, '.gitignore'), 'dist/\n*.generated.ts\n', 'utf8');
    await writeFile(join(ws, 'src', 'dag-core.ts'), '', 'utf8');
    await writeFile(join(ws, 'src', 'deep', 'dag-runner.ts'), '', 'utf8');
    await writeFile(join(ws, 'src', 'deep', 'app.test.ts'), '', 'utf8');
    await writeFile(join(ws, 'src', 'skip.generated.ts'), '', 'utf8');
    await writeFile(join(ws, 'dist', 'bundle.test.ts'), '', 'utf8');
    await writeFile(join(ws, 'build', 'artifact.ts'), '', 'utf8');
    await writeFile(join(ws, 'notes.md'), '', 'utf8');

    const fileFind = tools.get('file_find')!;

    // Glob: *.test.ts (respects .gitignore -> excludes dist/bundle.test.ts)
    const tests = await fileFind.execute({ pattern: '*.test.ts' }, { projectRoot: ws });
    expect(tests).toBe('src/deep/app.test.ts');

    // Glob: **/*.ts (respects .gitignore -> excludes *.generated.ts and dist/)
    const allTs = await fileFind.execute({ pattern: '**/*.ts' }, { projectRoot: ws });
    expect(allTs).toContain('src/dag-core.ts');
    expect(allTs).toContain('src/deep/dag-runner.ts');
    expect(allTs).toContain('src/deep/app.test.ts');
    expect(allTs).not.toContain('skip.generated.ts');
    expect(allTs).not.toContain('bundle.test.ts');

    // Glob: src/**/dag*.ts
    const dags = await fileFind.execute({ pattern: 'src/**/dag*.ts' }, { projectRoot: ws });
    expect(dags.split('\n')).toEqual(['src/dag-core.ts', 'src/deep/dag-runner.ts']);

    // Substring fallback (no glob metacharacters)
    const sub = await fileFind.execute({ pattern: 'notes' }, { projectRoot: ws });
    expect(sub).toBe('notes.md');

    // JS fallback when rg is unavailable (PATH empty) skips dist/ and build/ and still matches globs
    const originalPath = process.env.PATH;
    process.env.PATH = '';
    try {
      const fallback = await fileFind.execute({ pattern: 'src/**/dag*.ts' }, { projectRoot: ws });
      expect(fallback.split('\n')).toEqual(['src/dag-core.ts', 'src/deep/dag-runner.ts']);
      const fallbackAllTs = await fileFind.execute({ pattern: '**/*.ts' }, { projectRoot: ws });
      expect(fallbackAllTs).not.toContain('dist/');
      expect(fallbackAllTs).not.toContain('build/');
    } finally {
      process.env.PATH = originalPath;
    }

    // Cap at 200 entries with truncation notice
    const bigWs = await createWorkspace();
    await Promise.all(Array.from({ length: 225 }, (_, i) => writeFile(join(bigWs, `item-${String(i).padStart(3, '0')}.ts`), '', 'utf8')));
    const capped = await fileFind.execute({ pattern: '*.ts' }, { projectRoot: bigWs });
    const lines = capped.split('\n');
    expect(lines).toHaveLength(201);
    expect(lines[200]).toContain('showing 200 of 225 matching files');
  });

  it('caps file_list and dir_list at 500 entries with a truncation note', async () => {
    const ws = await createWorkspace();
    await Promise.all(Array.from({ length: 520 }, (_, i) => writeFile(join(ws, `f-${String(i).padStart(4, '0')}.txt`), 'x', 'utf8')));

    for (const slug of ['file_list', 'dir_list'] as const) {
      const out = await tools.get(slug)!.execute({ path: '.' }, { projectRoot: ws });
      const lines = out.split('\n');
      expect(lines).toHaveLength(501);
      expect(lines[0]).toMatch(/^\[file\] f-0000\.txt /);
      expect(lines[499]).toMatch(/^\[file\] f-0499\.txt /);
      expect(lines[500]).toContain('truncated: showing 500 of 520 entries');
    }
  });
});
