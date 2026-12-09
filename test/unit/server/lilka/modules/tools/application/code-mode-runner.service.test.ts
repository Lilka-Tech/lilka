import { describe, expect, it } from 'bun:test';
import { type CodeModeDispatch, CodeModeRunnerService } from '@/server/lilka/tools/application/services/code-mode-runner.service';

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

  it('streams console output as log events without returning it', async () => {
    const { events, final } = await collect(runner.run({ code: "console.log('hello', { n: 1 });\nreturn 'done';", dispatch: echo }));
    expect(final).toBe('done');
    expect(events).toEqual([expect.objectContaining({ type: 'code-mode-log', level: 'log', text: 'hello {"n":1}' })]);
  });

  it('tags nested events with the parent tool call id', async () => {
    const { events } = await collect(runner.run({ code: "await tools.echo({});\nreturn 'ok';", dispatch: echo, parentToolCallId: 'parent-1' }));
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((event) => event.parentToolCallId === 'parent-1')).toBe(true);
  });

  it('bounds an oversized final value', async () => {
    const { final } = await collect(runner.run({ code: "return 'x'.repeat(200000);", dispatch: echo }));
    expect(final).toEqual(expect.objectContaining({ __truncated: true }));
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
});
