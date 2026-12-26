import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { pruneToolOutput } from '@/server/lilka/tools/domain/services/tool-output-pruner';
import { extractImageMedia } from '@/server/shared/helpers/multimodal-tool-output.helper';
import type { CodeModeStreamEvent } from '@/server/shared/types/message-generation.type';

export type CodeModeDispatch = (name: string, args: Record<string, unknown>, abortSignal?: AbortSignal) => Promise<unknown>;

export type CodeModeRunInput = {
  code: string;
  dispatch: CodeModeDispatch;
  /** @deprecated Ignored. Code mode runs strictly in an ephemeral temp directory for chaining authorized tool calls. */
  workspaceCwd?: string | null;
  /** Permitted tool names exposed via Object.keys(tools) inside code mode. */
  availableTools?: string[];
  parentToolCallId?: string;
  abortSignal?: AbortSignal;
  /** Optional per-run ceiling; clamped between 1s and the global maximum. */
  timeoutMs?: number;
};

const DEFAULT_TIMEOUT_MS = 600_000;
const MAX_TIMEOUT_MS = 3_600_000;
const MAX_CODE_BYTES = 1_048_576;
const MAX_PROTOCOL_MESSAGE_BYTES = 12 * 1024 * 1024;
const MAX_TOOL_RESULT_BYTES = 6 * 1024 * 1024;
const MAX_FINAL_RESULT_BYTES = 128 * 1024;
const MAX_LOG_CHARS = 16_384;
const MAX_PREVIEW_CHARS = 16_384;
const MAX_CONCURRENT_CALLS = 8;
const RUNNER_FILE = 'main.ts';
const MODULE_OR_FS_REJECT_MESSAGE =
  'Module imports and direct filesystem access are not supported in code mode. Use authorized tools instead via await tools.<name>(args) (e.g. await tools.file_read({ path: "..." }), await tools.file_write({ path: "...", content: "..." }), await tools.run_shell({ command: "..." })).';

type ChildMessage =
  | { type: 'log'; level: 'log' | 'warn' | 'error'; text: string }
  | { type: 'call'; id: number; name: string; args: unknown }
  | { type: 'done'; value: unknown; hasReturnValue?: boolean; hasLastToolResult?: boolean; lastToolResult?: unknown }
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
 * Runs model-authored orchestration snippets in an ephemeral Bun subprocess and
 * lets them chain or parallelize authorized Lilka tools over a duplex NDJSON
 * protocol. Intermediate tool inputs/outputs stay inside the runtime; only the
 * compact value returned by the code reaches the model. Each nested call is
 * surfaced as a stream event so the interface can render it under the parent
 * `execute_tools` tool call.
 */
@Injectable()
export class CodeModeRunnerService {
  async *run(input: CodeModeRunInput): AsyncGenerator<unknown, void, unknown> {
    const code = input.code ?? '';
    if (Buffer.byteLength(code, 'utf8') > MAX_CODE_BYTES) throw new Error(`Code exceeds the maximum size of ${MAX_CODE_BYTES} bytes.`);
    const prepared = prepareCodeModeSource(code);
    const timeoutMs = Math.min(Math.max(input.timeoutMs ?? DEFAULT_TIMEOUT_MS, 1000), MAX_TIMEOUT_MS);
    const root = await mkdtemp(join(tmpdir(), 'lilka-code-mode-'));
    const runnerPath = join(root, RUNNER_FILE);
    const { source, userCodeLineOffset } = buildRunnerSource(prepared.body, input.availableTools);
    const userCodeLineCount = prepared.body.split('\n').length;
    await writeFile(runnerPath, source, 'utf8');

    const queue = new AsyncQueue<QueueItem>();
    const controller = new AbortController();
    let failure: Error | null = null;
    const child = Bun.spawn([process.execPath, 'run', runnerPath], {
      cwd: root,
      env: buildRunnerEnv(),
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
    const capturedLogs: string[] = [];
    let capturedLogChars = 0;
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
    const sendRawLine = async (line: string) => {
      try {
        child.stdin.write(`${line}\n`);
        await child.stdin.flush();
      } catch {
        // The child is gone; pending work is settled by the run teardown.
      }
    };
    const send = (message: unknown) => sendRawLine(JSON.stringify(message));

    try {
      for (;;) {
        const item = await queue.shift();
        if (item.type === 'eof') {
          if (failure) throw failure;
          const exitCode = await child.exited;
          await stderrText;
          if (exitCode !== 0) {
            const cleanedStderr = rewriteRunnerStack(stderr.trim(), userCodeLineOffset, userCodeLineCount).slice(0, 4000);
            throw new Error(`Code process exited with code ${exitCode}.${cleanedStderr ? ` ${cleanedStderr}` : ''}`);
          }
          throw new Error('Code execution ended without a result.');
        }
        if (item.type === 'failure') throw item.error;
        if (item.type === 'log') {
          const text = item.text.slice(0, MAX_LOG_CHARS);
          capturedLogChars = appendCapturedLog(capturedLogs, text, capturedLogChars, MAX_LOG_CHARS);
          yield {
            codeModeEvent: {
              type: 'code-mode-log',
              parentToolCallId: input.parentToolCallId,
              level: item.level,
              text,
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
              input: boundedParsedPreview(args),
            } satisfies CodeModeStreamEvent,
          };
          void (async () => {
            await acquire();
            const publish = async (event: CodeModeStreamEvent, reply: Record<string, unknown> | string) => {
              // Publish before replying so the terminal UI event cannot be
              // overtaken by a `done` message the child sends right after.
              queue.push({ type: 'dispatch', event });
              await (typeof reply === 'string' ? sendRawLine(reply) : send(reply));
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
              const { preview, wireJson } = prepareToolResultPayloads(result);
              await publish(
                {
                  type: 'code-mode-tool-result',
                  parentToolCallId: input.parentToolCallId,
                  toolCallId,
                  toolName,
                  output: preview,
                  status: 'done',
                },
                `{"type":"result","id":${item.id},"ok":true,"value":${wireJson}}`,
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
          yield boundedFinalValue(resolveDoneValue(item, capturedLogs), MAX_FINAL_RESULT_BYTES);
          return;
        }
        const error = new Error(item.message?.trim() || 'Code execution failed.');
        if (item.stack) error.stack = rewriteRunnerStack(item.stack, userCodeLineOffset, userCodeLineCount);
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
    if (message.type === 'done') return parseDoneMessage(message);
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

function parseDoneMessage(message: Record<string, unknown>): QueueItem {
  return {
    type: 'done',
    value: message.value,
    ...(typeof message.hasReturnValue === 'boolean' ? { hasReturnValue: message.hasReturnValue } : {}),
    ...(typeof message.hasLastToolResult === 'boolean' ? { hasLastToolResult: message.hasLastToolResult } : {}),
    ...('lastToolResult' in message ? { lastToolResult: message.lastToolResult } : {}),
  };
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

const TOOL_FAILURE_ENVELOPE_KEYS = new Set(['error', 'code', 'cause', 'nextStep', 'details', 'hint', 'similarTools']);

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function formatEnvelopeDetails(details: unknown): string | null {
  if (details === undefined || details === null) return null;
  const serialized = typeof details === 'string' ? details.trim() : serializeJsonValue(details).text;
  return serialized ? `Details: ${serialized.slice(0, 1000)}` : null;
}

function formatToolFailureEnvelope(record: Record<string, unknown>, baseError: string): string {
  const code = nonEmptyString(record.code);
  const parts: string[] = [code && !baseError.includes(code) ? `[${code}] ${baseError}` : baseError];
  const labeledFields: ReadonlyArray<[string, unknown]> = [
    ['Cause', record.cause],
    ['Hint', record.hint],
    ['Next step', record.nextStep],
  ];
  for (const [label, value] of labeledFields) {
    const text = nonEmptyString(value);
    if (text) parts.push(`${label}: ${text}`);
  }
  const detailsText = formatEnvelopeDetails(record.details);
  if (detailsText) parts.push(detailsText);
  const similar = Array.isArray(record.similarTools) ? record.similarTools.filter((item): item is string => typeof item === 'string' && item.length > 0) : [];
  if (similar.length > 0) parts.push(`Similar tools: ${similar.join(', ')}`);
  return parts.join(' ');
}

/** A discovery failure is any error-only or success:false envelope; ordinary tool payloads pass through. */
function toolFailureMessage(result: unknown): string | null {
  const record = recordOf(result);
  if (typeof record.error !== 'string') return null;
  if (record.success === true) return null;
  if (record.success === false) return formatToolFailureEnvelope(record, record.error);
  const keys = Object.keys(record);
  if (!keys.every((key) => TOOL_FAILURE_ENVELOPE_KEYS.has(key))) return null;
  return formatToolFailureEnvelope(record, record.error);
}

function createSafeJsonReplacer(state: { transformed: boolean }): (key: string, item: unknown) => unknown {
  const seen = new WeakSet<object>();
  return (_key: string, item: unknown) => {
    if (typeof item === 'bigint') {
      state.transformed = true;
      return `${item}n`;
    }
    if (item instanceof Error) {
      state.transformed = true;
      return { name: item.name, message: item.message, stack: item.stack };
    }
    if (item && typeof item === 'object') {
      if (seen.has(item)) {
        state.transformed = true;
        return '[Circular]';
      }
      seen.add(item);
    }
    return item;
  };
}

function serializeJsonValue(value: unknown): { text: string; transformed: boolean } {
  if (value === undefined) return { text: 'null', transformed: true };
  const state = { transformed: false };
  try {
    const text = JSON.stringify(value, createSafeJsonReplacer(state)) ?? 'null';
    return { text, transformed: state.transformed };
  } catch {
    return { text: JSON.stringify(String(value)), transformed: true };
  }
}

function prepareToolResultPayloads(result: unknown): { preview: unknown; wireJson: string } {
  const { text, transformed } = serializeJsonValue(result);
  const previewFits = text.length <= MAX_PREVIEW_CHARS;
  const normalized = previewFits && transformed ? (JSON.parse(text) as unknown) : result;
  const preview = previewFits ? normalized : { __truncated: true, chars: text.length, preview: text.slice(0, MAX_PREVIEW_CHARS) };
  const byteLength = Buffer.byteLength(text, 'utf8');
  const wireJson =
    byteLength <= MAX_TOOL_RESULT_BYTES ? text : JSON.stringify({ __truncated: true, bytes: byteLength, preview: text.slice(0, MAX_TOOL_RESULT_BYTES) });
  return { preview, wireJson };
}

function buildRunnerEnv(): Record<string, string> {
  const entries: Array<[string, string]> = ['PATH', 'HOME', 'LANG', 'TMPDIR', 'TZ'].flatMap((key) =>
    process.env[key] ? [[key, process.env[key] as string]] : [],
  );
  entries.push(['BUN_BE_BUN', '1']);
  return Object.fromEntries(entries);
}

function appendCapturedLog(buffer: string[], text: string, currentChars: number, maxChars: number): number {
  const remaining = maxChars - currentChars;
  if (remaining <= 0 || text.length === 0) return currentChars;
  const slice = text.slice(0, remaining);
  buffer.push(slice);
  return currentChars + slice.length;
}

function resolveDoneValue(
  item: { value: unknown; hasReturnValue?: boolean; hasLastToolResult?: boolean; lastToolResult?: unknown },
  capturedLogs: readonly string[],
): unknown {
  const logs = capturedLogs.length > 0 ? capturedLogs.join('\n') : null;
  const hasExplicitReturn = item.hasReturnValue === true || (item.hasReturnValue === undefined && item.value !== undefined);
  if (hasExplicitReturn) return logs ? { result: item.value, logs } : item.value;
  if (item.hasLastToolResult === true) return logs ? { result: item.lastToolResult, logs } : item.lastToolResult;
  if (logs) return { logs };
  return null;
}

const RUNNER_STACK_FRAME_RE = /(?:[^\s()'"]*[/\\])?main\.ts:(\d+)(?::(\d+))?/g;

function rewriteRunnerStack(text: string, userCodeLineOffset: number, userCodeLineCount: number): string {
  if (!text) return text;
  return text.replace(RUNNER_STACK_FRAME_RE, (match, lineStr: string, colStr?: string) => {
    const adjusted = Number(lineStr) - userCodeLineOffset;
    if (adjusted < 1 || adjusted > userCodeLineCount) return match;
    return `${RUNNER_FILE}:${adjusted}${colStr ? `:${colStr}` : ''}`;
  });
}

function boundedFinalValue(value: unknown, maxBytes: number): unknown {
  const normalized = value === undefined ? null : value;
  const { images, sanitizedPayload } = extractImageMedia(normalized);
  if (images.length === 0) return pruneToolOutput(sanitizedPayload, maxBytes);
  const prunedPayload = pruneToolOutput(sanitizedPayload, maxBytes);
  if (prunedPayload && typeof prunedPayload === 'object' && !Array.isArray(prunedPayload)) {
    return { ...(prunedPayload as Record<string, unknown>), __lilkaMedia: images };
  }
  return { value: prunedPayload, __lilkaMedia: images };
}

/** UI-only preview for already-JSON-parsed values: keeps small payloads intact without redundant round-trips. */
function boundedParsedPreview(value: unknown): unknown {
  const text = JSON.stringify(value) ?? 'null';
  if (text.length <= MAX_PREVIEW_CHARS) return value;
  return { __truncated: true, chars: text.length, preview: text.slice(0, MAX_PREVIEW_CHARS) };
}

const IDENT_CHAR_RE = /^[\w$]$/;
const WHITESPACE_CHAR_RE = /^\s$/;
const REGEX_PREFIX_CHARS = new Set(['', '(', '[', '{', ',', ';', ':', '=', '!', '?', '&', '|', '^', '~', '+', '-', '*', '%', '<', '>']);
const REGEX_PREFIX_KEYWORDS = new Set(['return', 'throw', 'case', 'in', 'of', 'typeof', 'void', 'delete', 'await', 'yield', 'new', 'else', 'do']);

const FORBIDDEN_CODE_MODE_PATTERNS: readonly RegExp[] = [
  /(?:^|[;\n])\s*import(?:\s+type\b|\s+[\w*{'"$])/,
  /(?<![.$\w])import\s*\(/,
  /(?:(?<![.$\w])|(?:globalThis|global|module|process\.mainModule)\s*\.\s*)require\s*(?:\(|\.\s*resolve\s*\()/,
  /(?<![\w$])createRequire\s*\(/,
  /(?<![.$\w])Bun\s*\.\s*(?:file|write)\s*\(/,
  /(?<![.$\w])process\s*\.\s*getBuiltinModule\s*\(/,
];

interface LexState {
  source: string;
  index: number;
  out: string[];
  templateBraceStack: number[];
  lastNonSpaceChar: string;
  lastWord: string;
  inWord: boolean;
}

function canStartRegex(state: LexState): boolean {
  return REGEX_PREFIX_CHARS.has(state.lastNonSpaceChar) || REGEX_PREFIX_KEYWORDS.has(state.lastWord);
}

function recordCodeChar(state: LexState, ch: string): void {
  state.out.push(ch);
  if (WHITESPACE_CHAR_RE.test(ch)) {
    state.inWord = false;
    return;
  }
  if (IDENT_CHAR_RE.test(ch)) {
    state.lastWord = state.inWord ? state.lastWord + ch : ch;
    state.inWord = true;
    state.lastNonSpaceChar = ch;
    return;
  }
  state.inWord = false;
  state.lastWord = '';
  state.lastNonSpaceChar = ch;
}

function scanLineComment(state: LexState): void {
  state.index += 2;
  while (state.index < state.source.length && state.source[state.index] !== '\n') {
    state.index += 1;
  }
  state.out.push(' ');
  state.inWord = false;
}

function scanBlockComment(state: LexState): void {
  state.index += 2;
  while (state.index < state.source.length) {
    if (state.source[state.index] === '*' && state.source[state.index + 1] === '/') {
      state.index += 2;
      break;
    }
    if (state.source[state.index] === '\n') state.out.push('\n');
    state.index += 1;
  }
  state.out.push(' ');
  state.inWord = false;
}

function scanQuotedString(state: LexState, quote: string): void {
  state.out.push(quote);
  state.index += 1;
  while (state.index < state.source.length) {
    const ch = state.source[state.index];
    state.index += 1;
    if (ch === '\\') {
      state.index += 1;
      continue;
    }
    if (ch === quote || ch === '\n') break;
  }
  state.out.push(quote);
  state.lastNonSpaceChar = quote;
  state.lastWord = '';
  state.inWord = false;
}

function scanTemplateChunk(state: LexState): void {
  state.out.push(' ');
  while (state.index < state.source.length) {
    const ch = state.source[state.index];
    if (ch === '\\') {
      state.index += 2;
      continue;
    }
    if (ch === '`') {
      state.index += 1;
      state.out.push(' ');
      state.lastNonSpaceChar = '`';
      state.lastWord = '';
      state.inWord = false;
      return;
    }
    if (ch === '$' && state.source[state.index + 1] === '{') {
      state.index += 2;
      state.templateBraceStack.push(0);
      state.out.push(' ');
      state.lastNonSpaceChar = '{';
      state.lastWord = '';
      state.inWord = false;
      return;
    }
    if (ch === '\n') state.out.push('\n');
    state.index += 1;
  }
}

function scanRegexLiteral(state: LexState): void {
  state.index += 1;
  let inCharClass = false;
  while (state.index < state.source.length) {
    const ch = state.source[state.index];
    state.index += 1;
    if (ch === '\\') {
      state.index += 1;
      continue;
    }
    if (ch === '\n') break;
    if (ch === '[') inCharClass = true;
    else if (ch === ']') inCharClass = false;
    else if (ch === '/' && !inCharClass) break;
  }
  state.out.push(' ');
  state.lastNonSpaceChar = '/';
  state.lastWord = '';
  state.inWord = false;
}

function scanSlash(state: LexState): void {
  const next = state.source[state.index + 1];
  if (next === '/') {
    scanLineComment(state);
    return;
  }
  if (next === '*') {
    scanBlockComment(state);
    return;
  }
  if (canStartRegex(state)) {
    scanRegexLiteral(state);
    return;
  }
  state.index += 1;
  recordCodeChar(state, '/');
}

function handleTemplateBrace(state: LexState, ch: string): boolean {
  const depthIndex = state.templateBraceStack.length - 1;
  if (depthIndex < 0) return false;
  if (ch === '{') {
    state.templateBraceStack[depthIndex] += 1;
    state.index += 1;
    recordCodeChar(state, ch);
    return true;
  }
  if (ch !== '}') return false;
  if (state.templateBraceStack[depthIndex] > 0) {
    state.templateBraceStack[depthIndex] -= 1;
    state.index += 1;
    recordCodeChar(state, ch);
    return true;
  }
  state.templateBraceStack.pop();
  state.index += 1;
  scanTemplateChunk(state);
  return true;
}

function stepLexer(state: LexState): void {
  const ch = state.source[state.index];
  if (ch === '/') {
    scanSlash(state);
    return;
  }
  if (ch === '"' || ch === "'") {
    scanQuotedString(state, ch);
    return;
  }
  if (ch === '`') {
    state.index += 1;
    scanTemplateChunk(state);
    return;
  }
  if (handleTemplateBrace(state, ch)) return;
  state.index += 1;
  recordCodeChar(state, ch);
}

function stripStringsAndComments(source: string): string {
  const state: LexState = {
    source,
    index: 0,
    out: [],
    templateBraceStack: [],
    lastNonSpaceChar: '',
    lastWord: '',
    inWord: false,
  };
  while (state.index < state.source.length) {
    stepLexer(state);
  }
  return state.out.join('');
}

export function prepareCodeModeSource(code: string): { body: string } {
  const stripped = stripStringsAndComments(code);
  if (FORBIDDEN_CODE_MODE_PATTERNS.some((pattern) => pattern.test(stripped))) {
    throw new Error(MODULE_OR_FS_REJECT_MESSAGE);
  }
  return { body: code };
}

function buildRunnerSource(code: string, availableTools?: readonly string[]): { source: string; userCodeLineOffset: number } {
  const availableList = Array.isArray(availableTools)
    ? [...new Set(availableTools.filter((name): name is string => typeof name === 'string' && name.length > 0))]
    : [];
  const prefix = `type Pending = { name: string; entryIndex: number; resolve: (value: unknown) => void; reject: (error: Error) => void };
type ToolCallRecord = { tool: string; ok: boolean; result?: unknown; error?: string };
const __MAX_TOOL_RESULTS = 50;
const __pending = new Map<number, Pending>();
const __inFlightPromises = new Set<Promise<unknown>>();
const __toolResults: Array<ToolCallRecord | undefined> = [];
let __nextId = 1;
let __lastToolResult: unknown;
let __toolCalls = 0;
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
const __availableTools: readonly string[] = ${JSON.stringify(availableList)};
const __availableToolsSet = new Set<string>(__availableTools);
const __makeToolInvoker = (property: string) => (...callArgs: unknown[]) => {
  if (callArgs.length > 1) {
    return Promise.reject(
      new TypeError(\`tools.\${property}() expects a single object argument (e.g. tools.\${property}({ ... })), received \${callArgs.length} positional arguments.\`),
    );
  }
  const rawArgs = callArgs[0];
  if (rawArgs !== undefined && (rawArgs === null || typeof rawArgs !== 'object' || Array.isArray(rawArgs))) {
    const received = rawArgs === null ? 'null' : Array.isArray(rawArgs) ? 'array' : typeof rawArgs;
    return Promise.reject(
      new TypeError(\`tools.\${property}() expects an object argument (e.g. tools.\${property}({ ... })), received \${received}.\`),
    );
  }
  const promise = new Promise<unknown>((resolve, reject) => {
    const id = __nextId++;
    const entryIndex = __toolResults.length < __MAX_TOOL_RESULTS ? __toolResults.length : -1;
    if (entryIndex >= 0) __toolResults.push(undefined);
    __pending.set(id, { name: property, entryIndex, resolve, reject });
    __send({ type: 'call', id, name: property, args: rawArgs ?? {} });
  });
  __inFlightPromises.add(promise);
  const __cleanup = () => {
    __inFlightPromises.delete(promise);
  };
  promise.then(__cleanup, __cleanup);
  return promise;
};
const tools = new Proxy({} as Record<string, (args?: Record<string, unknown>) => Promise<unknown>>, {
  get(_target, property) {
    if (typeof property !== 'string' || __reserved.has(property)) return undefined;
    return __makeToolInvoker(property);
  },
  has(_target, property) {
    return typeof property === 'string' && __availableToolsSet.has(property);
  },
  ownKeys() {
    return [...__availableTools];
  },
  getOwnPropertyDescriptor(_target, property) {
    if (typeof property !== 'string' || !__availableToolsSet.has(property)) return undefined;
    return { configurable: true, enumerable: true, writable: false, value: __makeToolInvoker(property) };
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
          if (message.ok) {
            __lastToolResult = message.value;
            __toolCalls += 1;
            if (pending.entryIndex >= 0) {
              __toolResults[pending.entryIndex] = { tool: pending.name, ok: true, result: message.value };
            }
            pending.resolve(message.value);
          } else {
            const errMessage = message.error || 'Tool call failed';
            if (pending.entryIndex >= 0) {
              __toolResults[pending.entryIndex] = { tool: pending.name, ok: false, error: errMessage };
            }
            pending.reject(new Error(errMessage));
          }
        }
      }
      index = buffer.indexOf('\\n');
    }
  }
})();
const __toWireValue = (value: unknown): string => {
  if (value === undefined) return 'null';
  const seen = new WeakSet<object>();
  try {
    return (
      JSON.stringify(value, (_key, item) => {
        if (typeof item === 'bigint') return String(item);
        if (item && typeof item === 'object') {
          if (seen.has(item)) return '[Circular]';
          seen.add(item);
        }
        return item;
      }) ?? 'null'
    );
  } catch {
    return JSON.stringify(String(value));
  }
};
try {
  const __value = await (async () => {
`;
  const suffix = `
  })();
  let __unawaitedCount = 0;
  while (__inFlightPromises.size > 0) {
    const __batch = [...__inFlightPromises];
    for (const __p of __batch) __inFlightPromises.delete(__p);
    __unawaitedCount += __batch.length;
    await Promise.allSettled(__batch);
  }
  const __hasReturnValue = __value !== undefined;
  let __hasLastToolResult = false;
  let __fallbackResult: unknown;
  if (!__hasReturnValue) {
    const __settled = __toolResults.filter((entry): entry is ToolCallRecord => entry !== undefined);
    if (__unawaitedCount > 0 && __settled.length > 0) {
      __hasLastToolResult = true;
      __fallbackResult = {
        note: 'Auto-awaited ' + __unawaitedCount + ' unawaited tool call(s). Always use \`await\` and explicit \`return\` in code_mode.',
        results: __settled.length === 1 && __settled[0].ok ? __settled[0].result : __settled,
      };
    } else if (__settled.length > 1) {
      __hasLastToolResult = true;
      __fallbackResult = {
        note: 'No explicit return statement; returning all ' + __settled.length + ' tool results in call order. Use explicit \`return\` for compact output.',
        results: __settled,
      };
    } else if (__settled.length === 1 && __toolCalls > 0) {
      __hasLastToolResult = true;
      __fallbackResult = __lastToolResult;
    }
  }
  const __doneParts = ['"type":"done"', '"value":' + __toWireValue(__value), '"hasReturnValue":' + String(__hasReturnValue)];
  if (__hasLastToolResult) {
    __doneParts.push('"hasLastToolResult":true');
    __doneParts.push('"lastToolResult":' + __toWireValue(__fallbackResult));
  }
  __rawWrite('{' + __doneParts.join(',') + '}\\n');
} catch (__error) {
  __send({
    type: 'error',
    message: __error instanceof Error ? __error.message : String(__error),
    stack: __error instanceof Error ? (__error.stack ?? null) : null,
  });
}
`;
  return {
    source: `${prefix}${code}${suffix}`,
    userCodeLineOffset: prefix.split('\n').length - 1,
  };
}
