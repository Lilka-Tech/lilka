import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { extractImageMedia } from '@/server/shared/helpers/multimodal-tool-output.helper';
import type { CodeModeStreamEvent } from '@/server/shared/types/message-generation.type';

export type CodeModeDispatch = (name: string, args: Record<string, unknown>, abortSignal?: AbortSignal) => Promise<unknown>;

export type CodeModeRunInput = {
  code: string;
  dispatch: CodeModeDispatch;
  parentToolCallId?: string;
  abortSignal?: AbortSignal;
  /** Optional per-run ceiling; clamped between 1s and the global maximum. */
  timeoutMs?: number;
};

const DEFAULT_TIMEOUT_MS = 120_000;
const MAX_TIMEOUT_MS = 300_000;
const MAX_CODE_BYTES = 1_048_576;
const MAX_PROTOCOL_MESSAGE_BYTES = 12 * 1024 * 1024;
const MAX_TOOL_RESULT_BYTES = 6 * 1024 * 1024;
const MAX_FINAL_RESULT_BYTES = 64 * 1024;
const MAX_LOG_CHARS = 16_384;
const MAX_PREVIEW_CHARS = 16_384;
const MAX_CONCURRENT_CALLS = 8;
const RUNNER_FILE = 'main.ts';

type ChildMessage =
  | { type: 'log'; level: 'log' | 'warn' | 'error'; text: string }
  | { type: 'call'; id: number; name: string; args: unknown }
  | { type: 'done'; value: unknown }
  | { type: 'error'; message?: string; stack?: string };

type QueueItem = ChildMessage | { type: 'dispatch'; event: CodeModeStreamEvent } | { type: 'failure'; error: Error } | { type: 'eof' };

/** FIFO bridge between the child stdout reader, tool dispatches and the generator. */
class AsyncQueue<T> {
  private readonly values: T[] = [];
  private readonly waiters: Array<(value: T) => void> = [];

  push(value: T): void {
    const waiter = this.waiters.shift();
    if (waiter) waiter(value);
    else this.values.push(value);
  }

  shift(): Promise<T> {
    const value = this.values.shift();
    if (value !== undefined) return Promise.resolve(value);
    return new Promise((resolve) => this.waiters.push(resolve));
  }
}

/**
 * Runs model-authored TypeScript in an ephemeral Bun subprocess and lets it
 * call authorized Lilka tools over a duplex NDJSON protocol. Intermediate tool
 * inputs/outputs stay inside the runtime; only the value returned by the code
 * reaches the model. Each nested call is surfaced as a stream event so the
 * interface can render it under the tool call that started the execution.
 */
@Injectable()
export class CodeModeRunnerService {
  async *run(input: CodeModeRunInput): AsyncGenerator<unknown, void, unknown> {
    const code = input.code ?? '';
    if (Buffer.byteLength(code, 'utf8') > MAX_CODE_BYTES) throw new Error(`Code exceeds the maximum size of ${MAX_CODE_BYTES} bytes.`);
    const timeoutMs = Math.min(Math.max(input.timeoutMs ?? DEFAULT_TIMEOUT_MS, 1000), MAX_TIMEOUT_MS);
    const root = await mkdtemp(join(tmpdir(), 'lilka-code-mode-'));
    const runnerPath = join(root, RUNNER_FILE);
    await writeFile(runnerPath, runnerSource(code), 'utf8');

    const queue = new AsyncQueue<QueueItem>();
    const controller = new AbortController();
    let failure: Error | null = null;
    const child = Bun.spawn(['bun', 'run', runnerPath], {
      cwd: root,
      env: Object.fromEntries(['PATH', 'HOME', 'LANG', 'TMPDIR', 'TZ'].flatMap((key) => (process.env[key] ? [[key, process.env[key] as string]] : []))),
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: 'pipe',
    });
    let stderr = '';
    const stop = (error: Error) => {
      failure ??= error;
      controller.abort();
      child.kill('SIGKILL');
    };
    const timer = setTimeout(() => stop(new Error(`Code execution exceeded ${timeoutMs}ms.`)), timeoutMs);
    const onAbort = () => stop(new Error('Code execution was cancelled.'));
    input.abortSignal?.addEventListener('abort', onAbort, { once: true });
    if (input.abortSignal?.aborted) onAbort();

    void readLines(child.stdout, queue);
    const stderrText = collectText(child.stderr).then((text) => {
      stderr = text;
    });

    let callCounter = 0;
    let inFlight = 0;
    const waiting: Array<() => void> = [];
    const acquire = async () => {
      if (inFlight < MAX_CONCURRENT_CALLS) {
        inFlight += 1;
        return;
      }
      await new Promise<void>((resolve) => waiting.push(resolve));
      inFlight += 1;
    };
    const release = () => {
      inFlight -= 1;
      waiting.shift()?.();
    };
    const send = async (message: unknown) => {
      try {
        child.stdin.write(`${JSON.stringify(message)}\n`);
        await child.stdin.flush();
      } catch {
        // The child is gone; pending work is settled by the run teardown.
      }
    };

    try {
      for (;;) {
        const item = await queue.shift();
        if (item.type === 'eof') {
          if (failure) throw failure;
          const exitCode = await child.exited;
          await stderrText;
          if (exitCode !== 0) throw new Error(`Code process exited with code ${exitCode}.${stderr.trim() ? ` ${stderr.trim().slice(0, 4000)}` : ''}`);
          throw new Error('Code execution ended without a result.');
        }
        if (item.type === 'failure') throw item.error;
        if (item.type === 'log') {
          yield {
            codeModeEvent: {
              type: 'code-mode-log',
              parentToolCallId: input.parentToolCallId,
              level: item.level,
              text: item.text.slice(0, MAX_LOG_CHARS),
            } satisfies CodeModeStreamEvent,
          };
          continue;
        }
        if (item.type === 'dispatch') {
          yield { codeModeEvent: item.event };
          continue;
        }
        if (item.type === 'call') {
          const toolCallId = `code-${++callCounter}`;
          const args = recordOf(item.args);
          const toolName = typeof item.name === 'string' ? item.name : String(item.name ?? 'tool');
          yield {
            codeModeEvent: {
              type: 'code-mode-tool-call',
              parentToolCallId: input.parentToolCallId,
              toolCallId,
              toolName,
              input: boundedPreview(args),
            } satisfies CodeModeStreamEvent,
          };
          void (async () => {
            await acquire();
            const publish = async (event: CodeModeStreamEvent, reply: Record<string, unknown>) => {
              // Publish before replying so the terminal UI event cannot be
              // overtaken by a `done` message the child sends right after.
              queue.push({ type: 'dispatch', event });
              await send(reply);
            };
            try {
              const result = await input.dispatch(toolName, args, controller.signal);
              const error = toolFailureMessage(result);
              if (error) {
                await publish(
                  { type: 'code-mode-tool-result', parentToolCallId: input.parentToolCallId, toolCallId, toolName, error, status: 'error' },
                  { type: 'result', id: item.id, ok: false, error },
                );
                return;
              }
              await publish(
                {
                  type: 'code-mode-tool-result',
                  parentToolCallId: input.parentToolCallId,
                  toolCallId,
                  toolName,
                  output: boundedPreview(result),
                  status: 'done',
                },
                { type: 'result', id: item.id, ok: true, value: boundedValue(result, MAX_TOOL_RESULT_BYTES) },
              );
            } catch (error) {
              const message = error instanceof Error ? error.message : String(error);
              await publish(
                { type: 'code-mode-tool-result', parentToolCallId: input.parentToolCallId, toolCallId, toolName, error: message, status: 'error' },
                { type: 'result', id: item.id, ok: false, error: message },
              );
            } finally {
              release();
            }
          })();
          continue;
        }
        if (item.type === 'done') {
          yield boundedFinalValue(item.value, MAX_FINAL_RESULT_BYTES);
          return;
        }
        const error = new Error(item.message?.trim() || 'Code execution failed.');
        if (item.stack) error.stack = item.stack;
        throw error;
      }
    } finally {
      clearTimeout(timer);
      input.abortSignal?.removeEventListener('abort', onAbort);
      controller.abort();
      try {
        child.stdin.end();
      } catch {
        // Already closed.
      }
      if (child.exitCode === null) child.kill('SIGKILL');
      await child.exited.catch(() => undefined);
      await rm(root, { recursive: true, force: true });
    }
  }
}

async function readLines(stream: ReadableStream<Uint8Array>, queue: AsyncQueue<QueueItem>): Promise<void> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      if (buffer.length > MAX_PROTOCOL_MESSAGE_BYTES) {
        queue.push({ type: 'failure', error: new Error('Code runtime sent an oversized protocol message.') });
        return;
      }
      let index = buffer.indexOf('\n');
      while (index >= 0) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 1);
        if (line.trim()) queue.push(parseChildMessage(line));
        index = buffer.indexOf('\n');
      }
    }
    if (buffer.trim()) queue.push(parseChildMessage(buffer));
  } finally {
    queue.push({ type: 'eof' });
    reader.releaseLock();
  }
}

function parseChildMessage(line: string): QueueItem {
  try {
    const message = JSON.parse(line) as Record<string, unknown>;
    if (message.type === 'log')
      return { type: 'log', level: message.level === 'warn' || message.level === 'error' ? message.level : 'log', text: String(message.text ?? '') };
    if (message.type === 'call' && typeof message.id === 'number')
      return { type: 'call', id: message.id, name: String(message.name ?? ''), args: message.args };
    if (message.type === 'done') return { type: 'done', value: message.value };
    if (message.type === 'error')
      return {
        type: 'error',
        message: typeof message.message === 'string' ? message.message : undefined,
        stack: typeof message.stack === 'string' ? message.stack : undefined,
      };
    return { type: 'failure', error: new Error(`Unknown code runtime message: ${String(message.type ?? '')}`) };
  } catch {
    return { type: 'failure', error: new Error('Code runtime emitted invalid JSON.') };
  }
}

async function collectText(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
      if (text.length > 64 * 1024) text = text.slice(0, 64 * 1024);
    }
  } finally {
    reader.releaseLock();
  }
  return text;
}

function recordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** A discovery failure is any error-only envelope; ordinary tool payloads pass through. */
function toolFailureMessage(result: unknown): string | null {
  const record = recordOf(result);
  if (typeof record.error !== 'string') return null;
  if (record.success === true) return null;
  if (record.success === false) return record.error;
  const keys = Object.keys(record);
  return keys.every((key) => ['error', 'code', 'cause', 'nextStep', 'details'].includes(key)) ? record.error : null;
}

function toJsonValue(value: unknown): unknown {
  if (value === undefined) return null;
  const seen = new WeakSet<object>();
  try {
    return JSON.parse(
      JSON.stringify(value, (_key, item: unknown) => {
        if (typeof item === 'bigint') return `${item}n`;
        if (item instanceof Error) return { name: item.name, message: item.message, stack: item.stack };
        if (item && typeof item === 'object') {
          if (seen.has(item)) return '[Circular]';
          seen.add(item);
        }
        return item;
      }) ?? 'null',
    ) as unknown;
  } catch {
    return String(value);
  }
}

function boundedValue(value: unknown, maxBytes: number): unknown {
  const json = toJsonValue(value);
  const text = JSON.stringify(json) ?? 'null';
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return json;
  return { __truncated: true, bytes: Buffer.byteLength(text, 'utf8'), preview: text.slice(0, maxBytes) };
}

function boundedFinalValue(value: unknown, maxBytes: number): unknown {
  const { images, sanitizedPayload } = extractImageMedia(toJsonValue(value));
  if (images.length === 0) return boundedValue(sanitizedPayload, maxBytes);
  const boundedText = boundedValue(sanitizedPayload, maxBytes);
  if (boundedText && typeof boundedText === 'object' && !Array.isArray(boundedText)) {
    return { ...(boundedText as Record<string, unknown>), __lilkaMedia: images };
  }
  return { value: boundedText, __lilkaMedia: images };
}

/** UI-only preview: keeps small payloads intact and never exceeds the chat budget. */
function boundedPreview(value: unknown): unknown {
  const json = toJsonValue(value);
  const text = JSON.stringify(json) ?? 'null';
  if (text.length <= MAX_PREVIEW_CHARS) return json;
  return { __truncated: true, chars: text.length, preview: text.slice(0, MAX_PREVIEW_CHARS) };
}

function runnerSource(code: string): string {
  return `type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void };
const __pending = new Map<number, Pending>();
let __nextId = 1;
const __rawWrite = process.stdout.write.bind(process.stdout);
const __send = (message: unknown) => {
  __rawWrite(JSON.stringify(message) + '\\n');
};
const __toText = (chunk: unknown) =>
  typeof chunk === 'string' ? chunk : chunk instanceof Uint8Array ? new TextDecoder().decode(chunk) : String(chunk);
process.stdout.write = ((chunk: unknown) => {
  __send({ type: 'log', level: 'log', text: __toText(chunk) });
  return true;
}) as typeof process.stdout.write;
const __format = (value: unknown) => {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
};
const console = {
  log: (...items: unknown[]) => __send({ type: 'log', level: 'log', text: items.map(__format).join(' ') }),
  info: (...items: unknown[]) => __send({ type: 'log', level: 'log', text: items.map(__format).join(' ') }),
  debug: (...items: unknown[]) => __send({ type: 'log', level: 'log', text: items.map(__format).join(' ') }),
  warn: (...items: unknown[]) => __send({ type: 'log', level: 'warn', text: items.map(__format).join(' ') }),
  error: (...items: unknown[]) => __send({ type: 'log', level: 'error', text: items.map(__format).join(' ') }),
};
const __reserved = new Set(['then', 'toJSON', 'toString', 'valueOf', 'constructor', 'inspect']);
const tools = new Proxy({} as Record<string, (args?: unknown) => Promise<unknown>>, {
  get(_target, property) {
    if (typeof property !== 'string' || __reserved.has(property)) return undefined;
    return (args?: unknown) =>
      new Promise<unknown>((resolve, reject) => {
        const id = __nextId++;
        __pending.set(id, { resolve, reject });
        __send({ type: 'call', id, name: property, args: args ?? {} });
      });
  },
});
void (async () => {
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of Bun.stdin.stream()) {
    buffer += decoder.decode(chunk, { stream: true });
    let index = buffer.indexOf('\\n');
    while (index >= 0) {
      const line = buffer.slice(0, index);
      buffer = buffer.slice(index + 1);
      if (line.trim()) {
        const message = JSON.parse(line) as { id?: number; ok?: boolean; value?: unknown; error?: string };
        const pending = message.id === undefined ? undefined : __pending.get(message.id);
        if (pending) {
          __pending.delete(message.id as number);
          if (message.ok) pending.resolve(message.value);
          else pending.reject(new Error(message.error || 'Tool call failed'));
        }
      }
      index = buffer.indexOf('\\n');
    }
  }
})();
const __jsonSafe = (value: unknown): unknown => {
  if (value === undefined) return null;
  try {
    return JSON.parse(JSON.stringify(value, (_key, item) => (typeof item === 'bigint' ? String(item) : item)));
  } catch {
    return String(value);
  }
};
try {
  const __value = await (async () => {
${code}
  })();
  __send({ type: 'done', value: __jsonSafe(__value) });
} catch (__error) {
  __send({
    type: 'error',
    message: __error instanceof Error ? __error.message : String(__error),
    stack: __error instanceof Error ? (__error.stack ?? null) : null,
  });
}
`;
}
