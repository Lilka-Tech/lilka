import { describe, expect, it } from 'bun:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type CodeModeDispatch, CodeModeRunnerService, prepareCodeModeSource } from '@/server/lilka/tools/application/services/code-mode-runner.service';
import { DotAgentsCodeModeCapabilityService } from '@/server/lilka/tools/application/services/dotagents-code-mode-capability.service';

const runner = new CodeModeRunnerService();

async function collect(generator: AsyncGenerator<unknown, void, unknown>): Promise<{ events: Array<Record<string, unknown>>; final: unknown }> {
  const events: Array<Record<string, unknown>> = [];
  let final: unknown;
  for await (const item of generator) {
    if (item && typeof item === 'object' && 'codeModeEvent' in item) events.push((item as { codeModeEvent: Record<string, unknown> }).codeModeEvent);
    else final = item;
  }
  return { events, final };
}

const echo: CodeModeDispatch = async (name, args) => ({ name, args });

describe('CodeModeRunnerService', () => {
  it('runs local logic and returns only the final value', async () => {
    const { events, final } = await collect(
      runner.run({
        code: 'const values = [1, 2, 3].map((n) => n * 2);\nreturn { total: values.reduce((a, b) => a + b, 0) };',
        dispatch: echo,
      }),
    );
    expect(events).toEqual([]);
    expect(final).toEqual({ total: 12 });
  });

  it('calls multiple tools and keeps intermediate results in the runtime', async () => {
    const calls: Array<[string, Record<string, unknown>]> = [];
    const dispatch: CodeModeDispatch = async (name, args) => {
      calls.push([name, args]);
      return Number(args.value) * 10;
    };
    const { events, final } = await collect(
      runner.run({
        code: 'const first = await tools.double({ value: 2 });\nconst second = await tools.double({ value: 3 });\nreturn first + second;',
        dispatch,
      }),
    );
    expect(calls).toEqual([
      ['double', { value: 2 }],
      ['double', { value: 3 }],
    ]);
    expect(events.map((event) => event.type)).toEqual(['code-mode-tool-call', 'code-mode-tool-result', 'code-mode-tool-call', 'code-mode-tool-result']);
    expect(final).toBe(50);
  });

  it('supports concurrent calls through Promise.all', async () => {
    const started: string[] = [];
    const dispatch: CodeModeDispatch = async (name, args) => {
      started.push(name);
      await new Promise((resolve) => setTimeout(resolve, 30));
      return args.value;
    };
    const { final } = await collect(
      runner.run({
        code: 'const [a, b] = await Promise.all([tools.slow({ value: 1 }), tools.slow({ value: 2 })]);\nreturn a + b;',
        dispatch,
      }),
    );
    expect(started).toEqual(['slow', 'slow']);
    expect(final).toBe(3);
  });

  it('rejects a failed tool call so the code can catch it', async () => {
    const dispatch: CodeModeDispatch = async () => {
      throw new Error('tool exploded');
    };
    const { final } = await collect(
      runner.run({
        code: "try {\n  await tools.boom({});\n  return 'not reached';\n} catch (error) {\n  return 'caught: ' + (error as Error).message;\n}",
        dispatch,
      }),
    );
    expect(final).toBe('caught: tool exploded');
  });

  it('rejects unknown-tool error envelopes that include similarTools', async () => {
    const dispatch: CodeModeDispatch = async () => ({
      error: 'Tool "file_raed" not found',
      similarTools: ['file_read', 'file_write'],
    });
    const { final } = await collect(
      runner.run({
        code: "try {\n  await tools.file_raed({});\n  return 'resolved';\n} catch (error) {\n  return (error as Error).message;\n}",
        dispatch,
      }),
    );
    expect(final).toBe('Tool "file_raed" not found Similar tools: file_read, file_write');
  });

  it('streams console output as log events and preserves logs alongside explicit return values', async () => {
    const { events, final } = await collect(runner.run({ code: "console.log('hello', { n: 1 });\nreturn 'done';", dispatch: echo }));
    expect(final).toEqual({ result: 'done', logs: 'hello {"n":1}' });
    expect(events).toEqual([expect.objectContaining({ type: 'code-mode-log', level: 'log', text: 'hello {"n":1}' })]);
  });

  it('returns captured console logs when no return value is produced', async () => {
    const { events, final } = await collect(runner.run({ code: "console.log('line 1');\nconsole.warn('line 2');", dispatch: echo }));
    expect(events).toHaveLength(2);
    expect(final).toEqual({ logs: 'line 1\nline 2' });
  });

  it('preserves explicit null return alongside console logs when both are produced', async () => {
    const { final } = await collect(runner.run({ code: "console.log('note');\nreturn null;", dispatch: echo }));
    expect(final).toEqual({ result: null, logs: 'note' });
  });

  it('returns the last resolved tool result when no return value or console log is produced', async () => {
    const echoArgs: CodeModeDispatch = async (_name, args) => args;
    const { final } = await collect(runner.run({ code: 'await tools.echo({ x: 1 });', dispatch: echoArgs }));
    expect(final).toEqual({ x: 1 });
  });

  it('preserves explicit null return even after a tool call resolves', async () => {
    const echoArgs: CodeModeDispatch = async (_name, args) => args;
    const { final } = await collect(runner.run({ code: 'await tools.echo({ x: 1 });\nreturn null;', dispatch: echoArgs }));
    expect(final).toBeNull();
  });

  it('preserves both lastToolResult and console logs when no explicit return is produced', async () => {
    const echoArgs: CodeModeDispatch = async (_name, args) => args;
    const { final } = await collect(runner.run({ code: "await tools.echo({ x: 1 });\nconsole.log('hi');", dispatch: echoArgs }));
    expect(final).toEqual({ result: { x: 1 }, logs: 'hi' });
  });

  it('spawns the runner with BUN_BE_BUN=1 for standalone binary portability', async () => {
    const { final } = await collect(runner.run({ code: 'return process.env.BUN_BE_BUN;', dispatch: echo }));
    expect(final).toBe('1');
  });

  it('tags nested events with the parent tool call id', async () => {
    const { events } = await collect(runner.run({ code: "await tools.echo({});\nreturn 'ok';", dispatch: echo, parentToolCallId: 'parent-1' }));
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((event) => event.parentToolCallId === 'parent-1')).toBe(true);
  });

  it('prunes oversized string and structured final values safely under the 128 KiB ceiling', async () => {
    const { final: mediumString } = await collect(runner.run({ code: "return 'm'.repeat(60000);", dispatch: echo }));
    expect(mediumString).toBe('m'.repeat(60000));

    const { final: hugeString } = await collect(runner.run({ code: "return 'x'.repeat(250000);", dispatch: echo }));
    expect(typeof hugeString).toBe('string');
    expect(hugeString as string).toContain('truncated: original');
    expect(Buffer.byteLength(JSON.stringify(hugeString), 'utf8')).toBeLessThanOrEqual(128 * 1024);

    const { final: hugeObj } = await collect(
      runner.run({ code: "return { items: Array.from({ length: 8000 }, (_, i) => 'row-' + i + '-' + 'z'.repeat(20)) };", dispatch: echo }),
    );
    expect(hugeObj).toEqual(expect.objectContaining({ truncated: true }));
    expect(Buffer.byteLength(JSON.stringify(hugeObj), 'utf8')).toBeLessThanOrEqual(128 * 1024);
  });

  it('stops on the declared timeout', async () => {
    await expect(collect(runner.run({ code: 'await new Promise(() => {});\nreturn 1;', dispatch: echo, timeoutMs: 1000 }))).rejects.toThrow(/exceeded 1000ms/);
  }, 10_000);

  it('stops when the turn is aborted', async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 50);
    await expect(collect(runner.run({ code: 'await new Promise(() => {});\nreturn 1;', dispatch: echo, abortSignal: controller.signal }))).rejects.toThrow(
      /cancelled/,
    );
  }, 10_000);

  it('rejects all static imports cleanly with a clear code-mode guidance message', async () => {
    const expectedMessage =
      'Module imports and direct filesystem access are not supported in code mode. Use authorized tools instead via await tools.<name>(args) (e.g. await tools.file_read({ path: "..." }), await tools.file_write({ path: "...", content: "..." }), await tools.run_shell({ command: "..." })).';

    for (const snippet of [
      "import { createHash } from 'node:crypto';\nreturn createHash('sha256').update('lilka').digest('hex');",
      "import { foo } from './src/ledger';\nreturn foo;",
      "// comment before import\nimport {\n  readFile,\n} from 'node:fs/promises';\nreturn readFile;",
      "/* block comment */\nimport 'side-effect';",
    ]) {
      expect(() => prepareCodeModeSource(snippet)).toThrow(expectedMessage);
      await expect(collect(runner.run({ code: snippet, dispatch: echo }))).rejects.toThrow(expectedMessage);
    }
  });

  it('rejects dynamic import(), require(), createRequire(), Bun.file(), and Bun.write() outside strings and comments', async () => {
    const expectedMessage =
      'Module imports and direct filesystem access are not supported in code mode. Use authorized tools instead via await tools.<name>(args) (e.g. await tools.file_read({ path: "..." }), await tools.file_write({ path: "...", content: "..." }), await tools.run_shell({ command: "..." })).';

    const blockedSnippets = [
      "const fs = await import('node:fs');\nreturn fs.readFileSync('fixtures/legacy-events.json', 'utf8');",
      'const crypto = await import("node:crypto");\nreturn crypto.randomUUID();',
      "const mod = await import /* sneaky */ ('node:path');\nreturn mod;",
      "const fs = require('fs');\nreturn fs.existsSync('.');",
      "const resolved = require.resolve('node:fs');\nreturn resolved;",
      "const fs = globalThis.require('node:fs');\nreturn fs;",
      "const req = createRequire(import.meta.url);\nreturn req('fs');",
      "const text = await Bun.file('fixtures/legacy-events.json').text();\nreturn text;",
      "await Bun.write('out.txt', 'hello');\nreturn 'ok';",
      "const fs = process.getBuiltinModule('node:fs');\nreturn fs;",
      `const s = \`prefix \${await import('node:fs')} suffix\`;\nreturn s;`,
    ];

    for (const snippet of blockedSnippets) {
      expect(() => prepareCodeModeSource(snippet)).toThrow(expectedMessage);
    }
    await expect(collect(runner.run({ code: blockedSnippets[0], dispatch: echo }))).rejects.toThrow(expectedMessage);
  });

  it('does not falsely reject import/require/Bun.file text inside strings, template literals, comments, or regex literals', async () => {
    const { final } = await collect(
      runner.run({
        code: [
          "// await import('node:fs'); require('fs'); Bun.file('a');",
          "/* createRequire(import.meta.url); Bun.write('x', 'y'); */",
          "const doubleQuoted = \"await import('node:fs') && require('fs') && Bun.file('a')\";",
          'const singleQuoted = \'import("node:crypto") and Bun.write("a", "b")\';',
          'const escaped = "quote \\" import(\'foo\')";',
          'const tpl = `',
          "  const fs = await import('node:fs');",
          "  const req = require('fs');",
          "  const file = Bun.file('fixtures/legacy-events.json');",
          `  \\\${await import('node:fs')}`,
          `  \${({ label: "ok" }).label} import("still-template-text")`,
          '`;',
          'const hasDynamicImport = /import\\(/.test(doubleQuoted);',
          'const strippedQuotes = singleQuoted.replace(/[\'"]/g, "");',
          'return { hasDynamicImport, strippedLen: strippedQuotes.length, hasEscaped: escaped.includes("import"), hasTpl: tpl.includes("still-template-text") };',
        ].join('\n'),
        dispatch: echo,
      }),
    );

    expect(final).toEqual({
      hasDynamicImport: true,
      strippedLen: 39,
      hasEscaped: true,
      hasTpl: true,
    });
  });

  it('runs in its ephemeral temp directory and never exposes WORKSPACE_ROOT even when workspaceCwd is passed', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'lilka-code-mode-ws-'));
    try {
      const workspaceReal = await realpath(workspace);
      const { final } = await collect(
        runner.run({
          workspaceCwd: workspace,
          code: 'return { cwd: process.cwd(), workspaceRoot: process.env.WORKSPACE_ROOT ?? null, scriptDir: import.meta.dir };',
          dispatch: echo,
        }),
      );
      const out = final as { cwd: string; workspaceRoot: string | null; scriptDir: string };
      expect(out.cwd).not.toBe(workspaceReal);
      expect(out.cwd).toBe(out.scriptDir);
      expect(out.workspaceRoot).toBeNull();
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  });

  it('exposes permitted tools via Object.keys(tools) and rejects positional non-object arguments with TypeError', async () => {
    const { final } = await collect(
      runner.run({
        availableTools: ['file_read', 'run_shell', 'git_status'],
        code: [
          'const keys = Object.keys(tools);',
          "const hasRead = 'file_read' in tools;",
          "const hasSecret = 'forbidden_tool' in tools;",
          'let positionalError = "";',
          'let multiArgError = "";',
          'try {',
          "  await (tools.file_read as unknown as (p: string) => Promise<unknown>)('src/dag.ts');",
          '} catch (err) {',
          '  positionalError = (err as Error).name + ": " + (err as Error).message;',
          '}',
          'try {',
          "  await (tools.run_shell as unknown as (a: unknown, b: unknown) => Promise<unknown>)({ command: 'echo 1' }, 'extra');",
          '} catch (err) {',
          '  multiArgError = (err as Error).name + ": " + (err as Error).message;',
          '}',
          'const noArgOk = await tools.git_status();',
          'return { keys, hasRead, hasSecret, positionalError, multiArgError, noArgOk };',
        ].join('\n'),
        dispatch: echo,
      }),
    );

    expect(final).toEqual({
      keys: ['file_read', 'run_shell', 'git_status'],
      hasRead: true,
      hasSecret: false,
      positionalError: 'TypeError: tools.file_read() expects an object argument (e.g. tools.file_read({ ... })), received string.',
      multiArgError: 'TypeError: tools.run_shell() expects a single object argument (e.g. tools.run_shell({ ... })), received 2 positional arguments.',
      noArgOk: { name: 'git_status', args: {} },
    });
  });

  it('preserves code, cause, hint, nextStep, and details in toolFailureMessage', async () => {
    const dispatch: CodeModeDispatch = async (name) => {
      if (name === 'structured_fail') {
        return {
          success: false,
          code: 'TOOL_VALIDATION_ERROR',
          error: 'Invalid parameter',
          cause: 'path missing',
          hint: 'pass relative path',
          nextStep: 'call search_tools',
          details: { field: 'path' },
        };
      }
      return { error: 'Element not found', hint: 'Call snapshot() first' };
    };

    const { final } = await collect(
      runner.run({
        code: [
          'let first = "";',
          'let second = "";',
          'try { await tools.structured_fail({}); } catch (err) { first = (err as Error).message; }',
          'try { await tools.browser_click({}); } catch (err) { second = (err as Error).message; }',
          'return { first, second };',
        ].join('\n'),
        dispatch,
      }),
    );

    expect((final as { first: string }).first).toContain('[TOOL_VALIDATION_ERROR]');
    expect((final as { first: string }).first).toContain('Invalid parameter');
    expect((final as { first: string }).first).toContain('Cause: path missing');
    expect((final as { first: string }).first).toContain('Hint: pass relative path');
    expect((final as { first: string }).first).toContain('Next step: call search_tools');
    expect((final as { first: string }).first).toContain('Details: {"field":"path"}');
    expect((final as { second: string }).second).toBe('Element not found Hint: Call snapshot() first');
  });

  it('rewrites error stack frames to the exact 1-based line number of the model snippet', async () => {
    let caught: Error | undefined;
    try {
      await collect(
        runner.run({
          code: ['const a = 1;', 'const b = 2;', 'throw new Error("boom-" + (a + b));'].join('\n'),
          dispatch: echo,
        }),
      );
    } catch (error) {
      caught = error as Error;
    }
    expect(caught).toBeDefined();
    expect(caught?.message).toBe('boom-3');
    expect(caught?.stack).toContain('main.ts:3:');
  });

  it('forwards availableTools through DotAgentsCodeModeCapabilityService without leaking WORKSPACE_ROOT', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'lilka-code-mode-cap-'));
    try {
      const workspaceReal = await realpath(workspace);
      const capability = new DotAgentsCodeModeCapabilityService(runner);
      const surface = capability.build({
        resolveWorkspaceRoot: async () => workspace,
        codeMode: {
          dispatch: echo,
          parentToolCallId: 'cap-1',
          listTools: async () => ['file_read', 'grep_search'],
        } as never,
      }) as { run: (input: unknown) => AsyncGenerator<unknown, void, unknown> };

      const { final } = await collect(
        surface.run({
          code: 'return { cwd: process.cwd(), workspaceRoot: process.env.WORKSPACE_ROOT ?? null, tools: Object.keys(tools) };',
        }),
      );
      const out = final as { cwd: string; workspaceRoot: string | null; tools: string[] };
      expect(out.cwd).not.toBe(workspaceReal);
      expect(out.workspaceRoot).toBeNull();
      expect(out.tools).toEqual(['file_read', 'grep_search']);
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  });

  it('ignores import lines inside template literals after the top-level prologue', async () => {
    const { final } = await collect(
      runner.run({
        code: [
          '// build a test file string',
          'const snippet = `',
          "import { describe, expect, it } from 'bun:test';",
          "import { helper } from './local';",
          '`;',
          "return { hasBunTest: snippet.includes('bun:test'), hasLocal: snippet.includes('./local') };",
        ].join('\n'),
        dispatch: echo,
      }),
    );
    expect(final).toEqual({ hasBunTest: true, hasLocal: true });
  });

  it('auto-awaits unawaited tool calls and returns their real result + note instead of null', async () => {
    const singleDispatch: CodeModeDispatch = async (name, args) => {
      await new Promise((resolve) => setTimeout(resolve, 25));
      return { tool: name, passed: true, args };
    };
    const { final: singleFinal } = await collect(
      runner.run({
        code: 'tools.run_shell({ command: "bun test" });',
        dispatch: singleDispatch,
      }),
    );
    expect(singleFinal).toEqual({
      note: 'Auto-awaited 1 unawaited tool call(s). Always use `await` and explicit `return` in code_mode.',
      results: { tool: 'run_shell', passed: true, args: { command: 'bun test' } },
    });

    const multiDispatch: CodeModeDispatch = async (name, args) => {
      await new Promise((resolve) => setTimeout(resolve, name === 'first' ? 35 : 10));
      if (name === 'boom') throw new Error('boom failed');
      return { name, args };
    };
    const { final: multiFinal } = await collect(
      runner.run({
        code: 'tools.first({ id: 1 });\ntools.boom({ id: 2 });',
        dispatch: multiDispatch,
      }),
    );
    expect(multiFinal).toEqual({
      note: 'Auto-awaited 2 unawaited tool call(s). Always use `await` and explicit `return` in code_mode.',
      results: [
        { tool: 'first', ok: true, result: { name: 'first', args: { id: 1 } } },
        { tool: 'boom', ok: false, error: 'boom failed' },
      ],
    });

    let completedSideEffect = false;
    const { final: explicitReturnFinal } = await collect(
      runner.run({
        code: 'tools.save({ ok: true });\nreturn "done";',
        dispatch: async () => {
          await new Promise((resolve) => setTimeout(resolve, 25));
          completedSideEffect = true;
          return 'saved';
        },
      }),
    );
    expect(completedSideEffect).toBe(true);
    expect(explicitReturnFinal).toBe('done');
  });

  it('returns all tool results in call order when multiple awaited calls have no explicit return statement', async () => {
    const dispatch: CodeModeDispatch = async (name, args) => {
      await new Promise((resolve) => setTimeout(resolve, name === 'read_a' ? 35 : 5));
      return `${name}:${String(args.path)}`;
    };
    const { final } = await collect(
      runner.run({
        code: 'await Promise.all([tools.read_a({ path: "src/dag.ts" }), tools.read_b({ path: "src/index.ts" })]);',
        dispatch,
      }),
    );
    expect(final).toEqual({
      note: 'No explicit return statement; returning all 2 tool results in call order. Use explicit `return` for compact output.',
      results: [
        { tool: 'read_a', ok: true, result: 'read_a:src/dag.ts' },
        { tool: 'read_b', ok: true, result: 'read_b:src/index.ts' },
      ],
    });
  });

  it('handles special non-JSON tool values (BigInt, Error, circular) and plain payloads without redundant round-trips', async () => {
    const dispatch: CodeModeDispatch = async (name) => {
      if (name === 'special') {
        const circular: Record<string, unknown> = { count: 42n, err: new Error('minor') };
        circular.self = circular;
        return circular;
      }
      return { ok: true, items: [1, 2, 3] };
    };
    const { events, final } = await collect(
      runner.run({
        code: [
          'const plain = await tools.plain({ k: "v" });',
          'const special = await tools.special({});',
          'return { plain, specialCount: special.count, selfMarker: special.self, errMsg: special.err.message, big: 7n };',
        ].join('\n'),
        dispatch,
      }),
    );

    expect(final).toEqual({
      plain: { ok: true, items: [1, 2, 3] },
      specialCount: '42n',
      selfMarker: '[Circular]',
      errMsg: 'minor',
      big: '7',
    });
    const resultEvents = events.filter((e) => e.type === 'code-mode-tool-result');
    expect(resultEvents).toHaveLength(2);
    expect(resultEvents[0]?.output).toEqual({ ok: true, items: [1, 2, 3] });
    expect(resultEvents[1]?.output).toMatchObject({ count: '42n', self: '[Circular]' });
  });
});
