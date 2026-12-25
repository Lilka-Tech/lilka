import { StringDecoder } from 'node:string_decoder';
import type { AcpUserPrompt, AcpUserPromptAnswer, AcpUserPromptResponse } from '@/server/shared/types/acp-user-prompt.type';

export class PromptInterruptedError extends Error {
  constructor(message = 'Prompt interrupted') {
    super(message);
    this.name = 'PromptInterruptedError';
  }
}

export type ParsedSlashCommand =
  | { kind: 'help' }
  | { kind: 'exit' }
  | { kind: 'new' }
  | { kind: 'agent'; target?: string }
  | { kind: 'model'; provider?: string; model?: string; raw?: string }
  | { kind: 'trace' }
  | { kind: 'history' }
  | { kind: 'paste' }
  | { kind: 'unknown'; command: string; args: string };

export type TurnInputResult =
  | { kind: 'eof' }
  | { kind: 'interrupted' }
  | { kind: 'slash'; command: ParsedSlashCommand; raw: string }
  | { kind: 'prompt'; text: string };

export interface CliInteractivePromptOptions {
  stdin: NodeJS.ReadableStream;
  stdout: NodeJS.WritableStream;
  stderr?: NodeJS.WritableStream;
  isTTY?: boolean;
  env?: NodeJS.ProcessEnv;
  promptText?: string;
  continuationPromptText?: string;
}

interface LineWaiter {
  resolve: (line: string | null) => void;
  reject: (error: Error) => void;
  cleanup?: () => void;
}

/**
 * Parses a single-line REPL slash command. Returns `null` when the line is normal prompt text.
 */
export function parseSlashCommand(rawInput: string): ParsedSlashCommand | null {
  const trimmed = rawInput.trim();
  if (!trimmed.startsWith('/')) return null;

  const firstSpace = trimmed.search(/\s/);
  const commandToken = (firstSpace === -1 ? trimmed : trimmed.slice(0, firstSpace)).toLowerCase();
  const argText = firstSpace === -1 ? '' : trimmed.slice(firstSpace).trim();

  switch (commandToken) {
    case '/help':
      return { kind: 'help' };
    case '/exit':
    case '/quit':
      return { kind: 'exit' };
    case '/clear':
    case '/new':
      return { kind: 'new' };
    case '/agent':
      return argText ? { kind: 'agent', target: argText } : { kind: 'agent' };
    case '/model': {
      if (!argText) return { kind: 'model' };
      const slashIdx = argText.indexOf('/');
      if (slashIdx > 0 && slashIdx < argText.length - 1) {
        return {
          kind: 'model',
          provider: argText.slice(0, slashIdx).trim(),
          model: argText.slice(slashIdx + 1).trim(),
          raw: argText,
        };
      }
      return { kind: 'model', model: argText, raw: argText };
    }
    case '/trace':
      return { kind: 'trace' };
    case '/history':
      return { kind: 'history' };
    case '/paste':
      return { kind: 'paste' };
    default:
      return { kind: 'unknown', command: commandToken, args: argText };
  }
}

export function formatReplSlashHelp(): string {
  return [
    'REPL commands:',
    '  /help                         Show available REPL commands',
    '  /exit, /quit                  Exit the chat session',
    '  /clear, /new                  Start a fresh conversation',
    '  /agent [name|id]              Show or switch the active agent',
    '  /model [provider/model|model] Show or switch the active model override',
    '  /trace                        Show token and tool summary of the last turn',
    '  /history                      Show current conversation ID and turn count',
    '  /paste                        Enter multiline paste mode (end with "/end" or ".")',
    '',
    'Tips:',
    '  - End a line with "\\" to continue typing on the next line.',
    '  - Press Ctrl+C while generating to cancel the active turn without exiting.',
    '  - Press Ctrl+C while idle (or Ctrl+D) to exit cleanly.',
  ].join('\n');
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function resolveOptionSelection(rawToken: string, options: Array<{ id: string; label: string }>): string | null {
  const token = rawToken.trim();
  if (!token) return null;

  if (/^\d+$/.test(token)) {
    const idx = Number.parseInt(token, 10) - 1;
    if (idx >= 0 && idx < options.length) {
      return options[idx].id;
    }
  }

  const exactId = options.find((opt) => opt.id === token);
  if (exactId) return exactId.id;

  const lower = token.toLowerCase();
  const byLowerId = options.find((opt) => opt.id.toLowerCase() === lower);
  if (byLowerId) return byLowerId.id;

  const byLabel = options.find((opt) => opt.label.toLowerCase() === lower);
  if (byLabel) return byLabel.id;

  return null;
}

const TRUTHY_BOOLEAN_INPUTS = new Set(['y', 'yes', 'true', '1']);
const FALSY_BOOLEAN_INPUTS = new Set(['n', 'no', 'false', '0']);
const CANCEL_TOKENS = new Set(['cancel', 'c']);
const DECLINE_TOKENS = new Set(['decline', 'd']);
const SKIP_TOKENS = new Set(['skip', 's']);

function parseBooleanInput(raw: string, defaultValue?: boolean): boolean | null {
  const normalized = raw.trim().toLowerCase();
  if (!normalized && defaultValue !== undefined) return defaultValue;
  if (TRUTHY_BOOLEAN_INPUTS.has(normalized)) return true;
  if (FALSY_BOOLEAN_INPUTS.has(normalized)) return false;
  return null;
}

function splitChoiceTokens(trimmed: string, allowMultiple: boolean): string[] {
  if (!allowMultiple) return [trimmed];
  return trimmed
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

function resolveOptionSelectionList(trimmed: string, options: Array<{ id: string; label: string }>, allowMultiple: boolean): string[] | null {
  const tokens = splitChoiceTokens(trimmed, allowMultiple);
  if (tokens.length === 0) return null;
  const resolved: string[] = [];
  for (const token of tokens) {
    const id = resolveOptionSelection(token, options);
    if (!id) return null;
    if (!resolved.includes(id)) resolved.push(id);
  }
  return resolved.length > 0 ? resolved : null;
}

function parseUnstructuredClosedValue(trimmed: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    const record = asRecord(parsed);
    return record ?? { value: parsed };
  } catch {
    return { value: trimmed };
  }
}

type ClosedFieldParseResult = { kind: 'value'; value: unknown } | { kind: 'omit' } | { kind: 'retry'; error: string };

function parseClosedNumericField(trimmed: string, fieldName: string, type: 'number' | 'integer'): ClosedFieldParseResult {
  const parsed = type === 'integer' ? Number.parseInt(trimmed, 10) : Number(trimmed);
  if (Number.isFinite(parsed)) {
    return { kind: 'value', value: parsed };
  }
  return { kind: 'retry', error: `Field "${fieldName}" expects a valid ${type}.\n` };
}

function parseClosedTextInput(trimmed: string, fieldName: string, prop: Record<string, unknown>, isRequired: boolean): ClosedFieldParseResult {
  if (!trimmed) {
    if (prop.default !== undefined) return { kind: 'value', value: prop.default };
    if (!isRequired) return { kind: 'omit' };
    return { kind: 'retry', error: `Field "${fieldName}" is required.\n` };
  }
  if (prop.type === 'number' || prop.type === 'integer') {
    return parseClosedNumericField(trimmed, fieldName, prop.type);
  }
  return { kind: 'value', value: trimmed };
}

function formatClosedFieldLabel(fieldName: string, prop: Record<string, unknown>): string {
  const title = typeof prop.title === 'string' && prop.title.trim() ? prop.title.trim() : fieldName;
  const description = typeof prop.description === 'string' && prop.description.trim() ? ` — ${prop.description.trim()}` : '';
  return `${title}${description}`;
}

function getAcpAbortResponse(prompt: AcpUserPrompt): AcpUserPromptResponse {
  return { outcome: prompt.method === 'elicitation/create' ? 'declined' : 'cancelled' };
}

function classifyAcpControlCommand(lowered: string, prompt: AcpUserPrompt): AcpUserPromptResponse | null {
  if (CANCEL_TOKENS.has(lowered)) return getAcpAbortResponse(prompt);
  if (DECLINE_TOKENS.has(lowered)) return { outcome: 'declined' };
  if (SKIP_TOKENS.has(lowered)) return { outcome: 'skipped' };
  return null;
}

const MAX_PROMPT_RETRIES = 5;

/**
 * Injectable stream-based interactive prompt coordinator for the Lilka CLI REPL.
 * Buffers lines from any `Readable` (including piped `PassThrough` streams in tests)
 * without dropping pre-buffered lines while turns execute.
 */
export class CliInteractivePromptService {
  private readonly stdin: NodeJS.ReadableStream;
  private readonly stdout: NodeJS.WritableStream;
  private readonly stderr: NodeJS.WritableStream;
  private readonly env: NodeJS.ProcessEnv;
  private readonly promptText: string;
  private readonly continuationPromptText: string;
  readonly isTTY: boolean;

  private readonly decoder = new StringDecoder('utf8');
  private readonly lineQueue: string[] = [];
  private readonly waiters: LineWaiter[] = [];
  private partial = '';
  private ended = false;
  private closed = false;
  private streamError: Error | null = null;

  private readonly onData = (chunk: Buffer | string) => {
    const decoded = typeof chunk === 'string' ? chunk : this.decoder.write(chunk);
    this.partial += decoded;

    let newlineIdx = this.partial.indexOf('\n');
    while (newlineIdx !== -1) {
      let line = this.partial.slice(0, newlineIdx);
      if (line.endsWith('\r')) {
        line = line.slice(0, -1);
      }
      this.partial = this.partial.slice(newlineIdx + 1);
      this.deliverLine(line);
      newlineIdx = this.partial.indexOf('\n');
    }
  };

  private readonly onEnd = () => {
    if (this.ended) return;
    this.ended = true;
    const tail = this.decoder.end();
    if (tail) this.partial += tail;
    if (this.partial.length > 0) {
      const finalLine = this.partial.endsWith('\r') ? this.partial.slice(0, -1) : this.partial;
      this.partial = '';
      this.deliverLine(finalLine);
    }
    this.drainWaitersWithEof();
  };

  private readonly onError = (error: Error) => {
    this.streamError = error;
    this.ended = true;
    while (this.waiters.length > 0) {
      const waiter = this.waiters.shift();
      if (!waiter) break;
      waiter.cleanup?.();
      waiter.reject(error);
    }
  };

  constructor(options: CliInteractivePromptOptions) {
    this.stdin = options.stdin;
    this.stdout = options.stdout;
    this.stderr = options.stderr ?? options.stdout;
    this.env = options.env ?? process.env;
    this.isTTY = options.isTTY ?? Boolean((options.stdin as NodeJS.ReadStream | undefined)?.isTTY);
    this.promptText = options.promptText ?? 'lilka> ';
    this.continuationPromptText = options.continuationPromptText ?? '... ';

    this.stdin.on('data', this.onData);
    this.stdin.on('end', this.onEnd);
    this.stdin.on('close', this.onEnd);
    this.stdin.on('error', this.onError);
    if (typeof (this.stdin as NodeJS.ReadStream).resume === 'function') {
      (this.stdin as NodeJS.ReadStream).resume();
    }
  }

  get isHeadless(): boolean {
    return this.env.LILKA_HEADLESS === 'true';
  }

  private deliverLine(line: string): void {
    const waiter = this.waiters.shift();
    if (waiter) {
      waiter.cleanup?.();
      waiter.resolve(line);
      return;
    }
    this.lineQueue.push(line);
  }

  private drainWaitersWithEof(): void {
    while (this.waiters.length > 0) {
      const waiter = this.waiters.shift();
      if (!waiter) break;
      waiter.cleanup?.();
      waiter.resolve(null);
    }
  }

  private enqueueLineWaiter(signal?: AbortSignal): Promise<string | null> {
    return new Promise<string | null>((resolve, reject) => {
      const waiter: LineWaiter = { resolve, reject };
      if (signal) {
        const onAbort = () => {
          const idx = this.waiters.indexOf(waiter);
          if (idx >= 0) this.waiters.splice(idx, 1);
          reject(new PromptInterruptedError());
        };
        signal.addEventListener('abort', onAbort, { once: true });
        waiter.cleanup = () => signal.removeEventListener('abort', onAbort);
      }
      this.waiters.push(waiter);
    });
  }

  private writeTtyPrompt(prompt?: string): void {
    if (prompt && this.isTTY) {
      this.stdout.write(prompt);
    }
  }

  private isStreamTerminated(): boolean {
    return this.ended || this.closed;
  }

  readLine(prompt?: string, signal?: AbortSignal): Promise<string | null> {
    this.writeTtyPrompt(prompt);
    if (this.lineQueue.length > 0) {
      return Promise.resolve(this.lineQueue.shift() ?? null);
    }
    if (this.streamError) return Promise.reject(this.streamError);
    if (this.isStreamTerminated()) return Promise.resolve(null);
    if (signal?.aborted) return Promise.reject(new PromptInterruptedError());

    return this.enqueueLineWaiter(signal);
  }

  private async readLineSafe(prompt?: string, signal?: AbortSignal): Promise<{ interrupted: true } | { interrupted: false; line: string | null }> {
    try {
      return { interrupted: false, line: await this.readLine(prompt, signal) };
    } catch (error) {
      if (error instanceof PromptInterruptedError) return { interrupted: true };
      throw error;
    }
  }

  private async readBackslashContinuation(firstLine: string, signal?: AbortSignal): Promise<string | null | 'interrupted'> {
    const lines: string[] = [firstLine.slice(0, -1)];
    while (true) {
      const result = await this.readLineSafe(this.continuationPromptText, signal);
      if (result.interrupted) return 'interrupted';
      if (result.line === null) break;
      if (!result.line.endsWith('\\')) {
        lines.push(result.line);
        break;
      }
      lines.push(result.line.slice(0, -1));
    }
    const combined = lines.join('\n').trim();
    return combined || null;
  }

  private async resolveSlashTurn(firstLine: string, slash: ParsedSlashCommand, signal?: AbortSignal): Promise<TurnInputResult | null> {
    if (slash.kind !== 'paste') {
      return { kind: 'slash', command: slash, raw: firstLine };
    }
    const pasted = await this.readPasteBlock(signal);
    if (pasted === 'interrupted') return { kind: 'interrupted' };
    return pasted ? { kind: 'prompt', text: pasted } : null;
  }

  private async resolveNonEmptyTurnLine(firstLine: string, signal?: AbortSignal): Promise<TurnInputResult | null> {
    if (firstLine.endsWith('\\')) {
      const continued = await this.readBackslashContinuation(firstLine, signal);
      if (continued === 'interrupted') return { kind: 'interrupted' };
      return continued ? { kind: 'prompt', text: continued } : null;
    }

    const slash = parseSlashCommand(firstLine);
    if (slash) {
      return this.resolveSlashTurn(firstLine, slash, signal);
    }

    return { kind: 'prompt', text: firstLine.trim() };
  }

  async readTurnInput(signal?: AbortSignal): Promise<TurnInputResult> {
    while (true) {
      const first = await this.readLineSafe(this.promptText, signal);
      if (first.interrupted) return { kind: 'interrupted' };
      if (first.line === null) return { kind: 'eof' };
      if (!first.line.trim()) continue;

      const resolved = await this.resolveNonEmptyTurnLine(first.line, signal);
      if (resolved) return resolved;
    }
  }

  private async readPasteBlock(signal?: AbortSignal): Promise<string | null | 'interrupted'> {
    this.stdout.write('Paste mode: enter multiline text, finish with "/end" or "." on its own line.\n');
    const lines: string[] = [];
    while (true) {
      const result = await this.readLineSafe('paste> ', signal);
      if (result.interrupted) return 'interrupted';
      if (result.line === null) break;
      const trimmed = result.line.trim();
      if (trimmed === '/end' || trimmed === '.') break;
      lines.push(result.line);
    }
    const text = lines.join('\n').trim();
    return text || null;
  }

  async promptConfirm(question: string, options: { defaultValue?: boolean; signal?: AbortSignal } = {}): Promise<boolean | null> {
    if (this.isHeadless) return null;
    const hint = options.defaultValue === true ? '[Y/n]' : options.defaultValue === false ? '[y/N]' : '[y/n]';
    for (let attempt = 0; attempt < MAX_PROMPT_RETRIES; attempt++) {
      this.stdout.write(`${question} ${hint} `);
      const result = await this.readLineSafe(undefined, options.signal);
      if (result.interrupted || result.line === null) return null;
      const parsed = parseBooleanInput(result.line, options.defaultValue);
      if (parsed !== null) return parsed;
      this.stderr.write('Please answer "y" or "n".\n');
    }
    return null;
  }

  private renderNumberedOptions(question: string, options: Array<{ id: string; label: string }>): void {
    this.stdout.write(`${question}\n`);
    options.forEach((option, index) => {
      const suffix = option.label !== option.id ? ` (${option.id})` : '';
      this.stdout.write(`  ${index + 1}. ${option.label}${suffix}\n`);
    });
  }

  private async readChoiceAttempt(
    hint: string,
    choices: Array<{ id: string; label: string }>,
    allowMultiple: boolean,
    signal?: AbortSignal,
  ): Promise<{ kind: 'cancel' } | { kind: 'selected'; values: string[] } | { kind: 'retry' }> {
    this.stdout.write(hint);
    const result = await this.readLineSafe(undefined, signal);
    if (result.interrupted || result.line === null) return { kind: 'cancel' };
    const trimmed = result.line.trim();
    if (!trimmed || trimmed.toLowerCase() === 'cancel') return { kind: 'cancel' };

    const selected = resolveOptionSelectionList(trimmed, choices, allowMultiple);
    return selected ? { kind: 'selected', values: selected } : { kind: 'retry' };
  }

  async promptChoice(
    question: string,
    choices: Array<{ id: string; label: string }>,
    options: { allowMultiple?: boolean; signal?: AbortSignal } = {},
  ): Promise<string[] | null> {
    if (this.isHeadless || choices.length === 0) return null;
    this.renderNumberedOptions(question, choices);

    const allowMultiple = options.allowMultiple === true;
    const hint = allowMultiple ? 'Select option(s) (comma-separated number/id, or "cancel"): ' : 'Select an option (number/id, or "cancel"): ';

    for (let attempt = 0; attempt < MAX_PROMPT_RETRIES; attempt++) {
      const outcome = await this.readChoiceAttempt(hint, choices, allowMultiple, options.signal);
      if (outcome.kind === 'cancel') return null;
      if (outcome.kind === 'selected') return outcome.values;
      this.stderr.write('Invalid selection. Enter a listed number or option ID.\n');
    }
    return null;
  }

  private async promptAcpQuestion(
    prompt: AcpUserPrompt,
    question: AcpUserPrompt['questions'][number],
    signal?: AbortSignal,
  ): Promise<{ answered: true; selectedIds: string[] } | { answered: false; response: AcpUserPromptResponse }> {
    this.renderNumberedOptions(question.prompt, question.options);
    const hint = question.allowMultiple
      ? 'Select one or more (comma-separated number/id, "skip", or "cancel"): '
      : 'Select an option (number/id, "skip", or "cancel"): ';

    for (let attempt = 0; attempt < MAX_PROMPT_RETRIES; attempt++) {
      this.stdout.write(hint);
      const result = await this.readLineSafe(undefined, signal);
      if (result.interrupted || result.line === null) {
        return { answered: false, response: getAcpAbortResponse(prompt) };
      }
      const trimmed = result.line.trim();
      const control = classifyAcpControlCommand(trimmed.toLowerCase(), prompt);
      if (control) return { answered: false, response: control };

      const resolved = resolveOptionSelectionList(trimmed, question.options, question.allowMultiple === true);
      if (resolved) return { answered: true, selectedIds: resolved };
      this.stderr.write('Invalid selection. Choose a listed number, option ID, "skip", or "cancel".\n');
    }

    return { answered: false, response: getAcpAbortResponse(prompt) };
  }

  async promptAcpUserPrompt(prompt: AcpUserPrompt, signal?: AbortSignal): Promise<AcpUserPromptResponse> {
    if (this.isHeadless) {
      return { ...getAcpAbortResponse(prompt), reason: 'headless' };
    }

    const header = prompt.title ? `[input required] ${prompt.title}` : '[input required] Agent confirmation';
    this.stdout.write(`\n${header}\n`);

    const answers: AcpUserPromptAnswer[] = [];
    for (const question of prompt.questions) {
      const outcome = await this.promptAcpQuestion(prompt, question, signal);
      if (!outcome.answered) return outcome.response;
      answers.push({ questionId: question.id, selectedOptionIds: outcome.selectedIds });
    }

    return { outcome: 'answered', answers };
  }

  private async promptUnstructuredClosedInput(signal?: AbortSignal): Promise<Record<string, unknown> | null> {
    this.stdout.write('Enter JSON object or value (or "cancel"): ');
    const result = await this.readLineSafe(undefined, signal);
    if (result.interrupted || result.line === null) return null;
    const trimmed = result.line.trim();
    if (trimmed.toLowerCase() === 'cancel') return null;
    return parseUnstructuredClosedValue(trimmed);
  }

  private async promptClosedEnumField(
    label: string,
    enumValues: unknown[],
    signal?: AbortSignal,
  ): Promise<{ cancelled: true } | { cancelled: false; value: unknown }> {
    const choices = enumValues.map((value) => {
      const text = String(value);
      return { id: text, label: text };
    });
    const selected = await this.promptChoice(label, choices, { allowMultiple: false, signal });
    if (!selected || selected.length === 0) return { cancelled: true };
    const matchedIndex = choices.findIndex((choice) => choice.id === selected[0]);
    return { cancelled: false, value: matchedIndex >= 0 ? enumValues[matchedIndex] : selected[0] };
  }

  private async promptClosedScalarField(
    fieldName: string,
    label: string,
    prop: Record<string, unknown>,
    isRequired: boolean,
    signal?: AbortSignal,
  ): Promise<{ cancelled: true } | { cancelled: false; hasValue: boolean; value?: unknown }> {
    const defaultHint = prop.default !== undefined ? ` [default: ${String(prop.default)}]` : '';
    for (let attempt = 0; attempt < MAX_PROMPT_RETRIES; attempt++) {
      this.stdout.write(`${label}${defaultHint}: `);
      const result = await this.readLineSafe(undefined, signal);
      if (result.interrupted || result.line === null) return { cancelled: true };
      const trimmed = result.line.trim();
      if (trimmed.toLowerCase() === 'cancel') return { cancelled: true };

      const parsed = parseClosedTextInput(trimmed, fieldName, prop, isRequired);
      if (parsed.kind === 'value') return { cancelled: false, hasValue: true, value: parsed.value };
      if (parsed.kind === 'omit') return { cancelled: false, hasValue: false };
      this.stderr.write(parsed.error);
    }
    return isRequired ? { cancelled: true } : { cancelled: false, hasValue: false };
  }

  private async promptClosedSchemaField(
    fieldName: string,
    rawProp: unknown,
    isRequired: boolean,
    signal?: AbortSignal,
  ): Promise<{ cancelled: true } | { cancelled: false; hasValue: boolean; value?: unknown }> {
    const prop = asRecord(rawProp) ?? {};
    const label = formatClosedFieldLabel(fieldName, prop);

    if (Array.isArray(prop.enum) && prop.enum.length > 0) {
      const enumOutcome = await this.promptClosedEnumField(label, prop.enum, signal);
      return enumOutcome.cancelled ? { cancelled: true } : { cancelled: false, hasValue: true, value: enumOutcome.value };
    }
    if (prop.type === 'boolean') {
      const defaultBool = typeof prop.default === 'boolean' ? prop.default : undefined;
      const confirmed = await this.promptConfirm(label, { defaultValue: defaultBool, signal });
      return confirmed === null ? { cancelled: true } : { cancelled: false, hasValue: true, value: confirmed };
    }
    return this.promptClosedScalarField(fieldName, label, prop, isRequired, signal);
  }

  async promptClosedInput(
    request: { requestId: string; version: number; schema: Record<string, unknown> },
    signal?: AbortSignal,
  ): Promise<Record<string, unknown> | null> {
    if (this.isHeadless) return null;

    this.stdout.write(`\n[checkpoint input required] request=${request.requestId} (version ${request.version})\n`);
    const properties = asRecord(request.schema.properties);
    if (!properties || Object.keys(properties).length === 0) {
      return this.promptUnstructuredClosedInput(signal);
    }

    const requiredSet = new Set(
      Array.isArray(request.schema.required) ? request.schema.required.filter((item): item is string => typeof item === 'string') : [],
    );
    const values: Record<string, unknown> = {};
    for (const [fieldName, rawProp] of Object.entries(properties)) {
      const outcome = await this.promptClosedSchemaField(fieldName, rawProp, requiredSet.has(fieldName), signal);
      if (outcome.cancelled) return null;
      if (outcome.hasValue) values[fieldName] = outcome.value;
    }

    return values;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.ended = true;
    this.stdin.removeListener('data', this.onData);
    this.stdin.removeListener('end', this.onEnd);
    this.stdin.removeListener('close', this.onEnd);
    this.stdin.removeListener('error', this.onError);
    this.drainWaitersWithEof();
    if (typeof (this.stdin as NodeJS.ReadStream).pause === 'function') {
      (this.stdin as NodeJS.ReadStream).pause();
    }
  }
}
