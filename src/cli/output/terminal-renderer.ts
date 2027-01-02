import type { ConversationGenerationTransportChunk, DomainLanguageModelUsage } from '@/server/shared/types/message-generation.type';

const ANSI = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  italic: '\x1b[3m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
  gray: '\x1b[90m',
} as const;

export interface TerminalUsageSummary {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  totalTokens: number;
}

export interface TerminalToolRecord {
  toolCallId?: string;
  toolName: string;
  compactArgs: string;
  durationMs?: number;
  ok?: boolean;
  summary?: string;
}

export interface TerminalTurnSummary {
  model: string | null;
  durationMs: number;
  usage: TerminalUsageSummary;
  toolCalls: TerminalToolRecord[];
  toolCallCount: number;
  toolErrorCount: number;
  text: string;
  status: 'completed' | 'cancelled' | 'error';
}

export interface TerminalStreamRendererOptions {
  stdout: NodeJS.WritableStream;
  stderr?: NodeJS.WritableStream;
  isTTY?: boolean;
  showReasoning?: boolean;
  env?: NodeJS.ProcessEnv;
  color?: boolean;
}

export interface RenderTurnFooterOverride {
  model?: string | null;
  durationMs?: number;
  usage?: Partial<TerminalUsageSummary>;
  status?: 'completed' | 'cancelled' | 'error';
}

interface ActiveToolCallState {
  toolName: string;
  startedAtMs: number;
  recordIndex: number;
}

export function shouldUseAnsiColor(options: { isTTY?: boolean; stdout?: NodeJS.WritableStream; env?: NodeJS.ProcessEnv; color?: boolean } = {}): boolean {
  if (options.color === false) return false;
  const env = options.env ?? process.env;
  if (env.NO_COLOR !== undefined) return false;
  if (env.TERM?.trim().toLowerCase() === 'dumb') return false;
  const isTTY = options.isTTY ?? Boolean((options.stdout as NodeJS.WriteStream | undefined)?.isTTY);
  return isTTY;
}

export function formatDurationMs(durationMs: number): string {
  const safeMs = Math.max(0, Math.round(durationMs));
  if (safeMs < 1_000) return `${safeMs}ms`;
  const seconds = safeMs / 1_000;
  if (seconds < 60) return `${seconds.toFixed(seconds >= 10 ? 1 : 2)}s`;
  const mins = Math.floor(seconds / 60);
  const remSeconds = Math.round(seconds % 60);
  return `${mins}m${remSeconds}s`;
}

function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function truncateText(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  if (maxLength <= 1) return value.slice(0, maxLength);
  return `${value.slice(0, maxLength - 1)}…`;
}

function safeJsonStringify(value: unknown): string {
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return String(value);
  }
}

function formatCompactValue(value: unknown, maxLength = 40): string {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (typeof value === 'string') return JSON.stringify(truncateText(collapseWhitespace(value), maxLength));
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return truncateText(collapseWhitespace(safeJsonStringify(value)), maxLength);
}

export function formatCompactToolArgs(input: unknown, maxLength = 100): string {
  if (input === undefined || input === null) return '';
  if (typeof input === 'string') {
    return truncateText(collapseWhitespace(input), maxLength);
  }
  if (typeof input === 'object' && !Array.isArray(input)) {
    const entries = Object.entries(input as Record<string, unknown>);
    if (entries.length === 0) return '';
    const formatted = entries.map(([key, val]) => `${key}=${formatCompactValue(val, 42)}`).join(', ');
    return truncateText(formatted, maxLength);
  }
  return truncateText(collapseWhitespace(safeJsonStringify(input)), maxLength);
}

const TOOL_PREVIEW_KEYS = ['summary', 'message', 'output', 'stdout', 'text', 'result'] as const;

function extractRecordPreview(record: Record<string, unknown>, maxLength: number): string | null {
  for (const key of TOOL_PREVIEW_KEYS) {
    const candidate = record[key];
    if (typeof candidate === 'string' && candidate.trim()) {
      return truncateText(collapseWhitespace(candidate), maxLength);
    }
  }
  return null;
}

export function formatCompactToolPreview(output: unknown, maxLength = 80): string {
  if (output === undefined || output === null) return 'ok';
  if (typeof output === 'string') {
    const normalized = collapseWhitespace(output);
    return normalized ? truncateText(normalized, maxLength) : 'ok';
  }
  if (typeof output === 'object' && !Array.isArray(output)) {
    const extracted = extractRecordPreview(output as Record<string, unknown>, maxLength);
    if (extracted) return extracted;
  }
  const serialized = collapseWhitespace(safeJsonStringify(output));
  return serialized ? truncateText(serialized, maxLength) : 'ok';
}

function formatErrorSummary(error: unknown, maxLength = 120): string {
  if (typeof error === 'string') return truncateText(collapseWhitespace(error), maxLength);
  if (error instanceof Error) return truncateText(collapseWhitespace(error.message), maxLength);
  if (error && typeof error === 'object' && 'message' in error && typeof (error as { message?: unknown }).message === 'string') {
    return truncateText(collapseWhitespace((error as { message: string }).message), maxLength);
  }
  return truncateText(collapseWhitespace(safeJsonStringify(error)), maxLength);
}

function emptyUsage(): TerminalUsageSummary {
  return {
    inputTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
  };
}

function normalizeUsage(raw: DomainLanguageModelUsage | undefined): TerminalUsageSummary | null {
  if (!raw) return null;
  const inputTokens = toNonNegativeInt(raw.inputTokens ?? raw.promptTokens);
  const cachedInputTokens = toNonNegativeInt(raw.cachedInputTokens);
  const outputTokens = toNonNegativeInt(raw.outputTokens ?? raw.completionTokens);
  const reasoningTokens = toNonNegativeInt(raw.reasoningTokens);
  const totalTokens = toNonNegativeInt(raw.totalTokens) || inputTokens + outputTokens;
  const counts = [inputTokens, cachedInputTokens, outputTokens, reasoningTokens, totalTokens];
  if (counts.every((count) => count === 0)) return null;
  return { inputTokens, cachedInputTokens, outputTokens, reasoningTokens, totalTokens };
}

function pickPositiveOverride(override: number | undefined, fallback: number): number {
  return override && override > 0 ? override : fallback;
}

function mergeUsageSummary(base: TerminalUsageSummary, override?: Partial<TerminalUsageSummary>): TerminalUsageSummary {
  const inputTokens = pickPositiveOverride(override?.inputTokens, base.inputTokens);
  const cachedInputTokens = pickPositiveOverride(override?.cachedInputTokens, base.cachedInputTokens);
  const outputTokens = pickPositiveOverride(override?.outputTokens, base.outputTokens);
  const reasoningTokens = pickPositiveOverride(override?.reasoningTokens, base.reasoningTokens);
  const fallbackTotal = base.totalTokens || inputTokens + outputTokens;
  return {
    inputTokens,
    cachedInputTokens,
    outputTokens,
    reasoningTokens,
    totalTokens: pickPositiveOverride(override?.totalTokens, fallbackTotal),
  };
}

function toNonNegativeInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 0;
  return Math.round(value);
}

function addUsage(target: TerminalUsageSummary, delta: TerminalUsageSummary): void {
  target.inputTokens += delta.inputTokens;
  target.cachedInputTokens += delta.cachedInputTokens;
  target.outputTokens += delta.outputTokens;
  target.reasoningTokens += delta.reasoningTokens;
  target.totalTokens += delta.totalTokens;
}

/**
 * Dependency-free ANSI/TTY-aware incremental stream renderer for Lilka CLI chat turns.
 */
export class TerminalStreamRenderer {
  private readonly stdout: NodeJS.WritableStream;
  private readonly stderr: NodeJS.WritableStream;
  readonly isTTY: boolean;
  readonly colorEnabled: boolean;
  readonly showReasoning: boolean;

  private activeModel: string | null = null;
  private turnStartedAtMs = Date.now();
  private turnStatus: 'completed' | 'cancelled' | 'error' = 'completed';

  private accumulatedText = '';
  private wroteAnyOutput = false;
  private atLineStart = true;
  private inReasoning = false;
  private reasoningIndicatorPrinted = false;

  // Incremental TTY markdown state for headings and code fences
  private inCodeFence = false;
  private lineStyleActive = false;
  private pendingLinePrefix = '';

  private readonly activeTools = new Map<string, ActiveToolCallState>();
  private readonly fallbackToolStack: ActiveToolCallState[] = [];
  private toolCalls: TerminalToolRecord[] = [];
  private toolErrorCount = 0;

  private stepUsage: TerminalUsageSummary = emptyUsage();
  private finishUsage: TerminalUsageSummary | null = null;

  constructor(options: TerminalStreamRendererOptions) {
    this.stdout = options.stdout;
    this.stderr = options.stderr ?? options.stdout;
    this.isTTY = options.isTTY ?? Boolean((options.stdout as NodeJS.WriteStream | undefined)?.isTTY);
    this.colorEnabled = shouldUseAnsiColor({
      isTTY: this.isTTY,
      stdout: options.stdout,
      env: options.env,
      color: options.color,
    });
    this.showReasoning = options.showReasoning === true;
  }

  private style(codes: string, text: string): string {
    if (!this.colorEnabled || !text) return text;
    return `${codes}${text}${ANSI.reset}`;
  }

  formatDim(text: string): string {
    return this.style(ANSI.dim, text);
  }

  formatBold(text: string): string {
    return this.style(ANSI.bold, text);
  }

  formatCyan(text: string): string {
    return this.style(ANSI.cyan, text);
  }

  formatGreen(text: string): string {
    return this.style(ANSI.green, text);
  }

  formatRed(text: string): string {
    return this.style(ANSI.red, text);
  }

  formatYellow(text: string): string {
    return this.style(ANSI.yellow, text);
  }

  formatGray(text: string): string {
    return this.style(ANSI.gray, text);
  }

  writeLine(text: string): void {
    this.stdout.write(`${text}\n`);
  }

  writeInfo(text: string): void {
    this.stdout.write(`${this.formatDim(text)}\n`);
  }

  writeWarning(text: string): void {
    this.stderr.write(`${this.formatYellow(text)}\n`);
  }

  writeError(text: string): void {
    this.stderr.write(`${this.formatRed(text)}\n`);
  }

  resetTurn(meta: { model?: string | null; startedAtMs?: number } = {}): void {
    this.activeModel = meta.model ?? null;
    this.turnStartedAtMs = meta.startedAtMs ?? Date.now();
    this.turnStatus = 'completed';
    this.accumulatedText = '';
    this.wroteAnyOutput = false;
    this.atLineStart = true;
    this.inReasoning = false;
    this.reasoningIndicatorPrinted = false;
    this.inCodeFence = false;
    this.lineStyleActive = false;
    this.pendingLinePrefix = '';
    this.activeTools.clear();
    this.fallbackToolStack.length = 0;
    this.toolCalls = [];
    this.toolErrorCount = 0;
    this.stepUsage = emptyUsage();
    this.finishUsage = null;
  }

  private handleNonEmptyDelta(kind: 'text' | 'reasoning', text: unknown): void {
    if (typeof text !== 'string' || text.length === 0) return;
    if (kind === 'text') this.renderTextDelta(text);
    else this.renderReasoningDelta(text);
  }

  private renderChunkError(error: unknown): void {
    this.turnStatus = 'error';
    this.prepareBlockLine();
    this.writeRaw(`${this.formatRed('✗ error:')} ${formatErrorSummary(error, 240)}\n`);
    this.atLineStart = true;
  }

  private renderChunkInterrupted(code: string, message: string): void {
    this.turnStatus = 'error';
    this.prepareBlockLine();
    this.writeRaw(`${this.formatYellow(`⚠ interrupted (${code}):`)} ${message}\n`);
    this.atLineStart = true;
  }

  private renderChunkFallback(from: string, to: string, reason?: string): void {
    this.prepareBlockLine();
    const reasonText = reason ? ` (${truncateText(collapseWhitespace(reason), 60)})` : '';
    this.writeRaw(`${this.formatDim(`[fallback: ${from} -> ${to}${reasonText}]`)}\n`);
    this.atLineStart = true;
  }

  private renderChunkCompacted(tokensBefore: number, tokensAfter: number): void {
    this.prepareBlockLine();
    this.writeRaw(`${this.formatDim(`[context compacted: ${tokensBefore} -> ${tokensAfter} tokens]`)}\n`);
    this.atLineStart = true;
  }

  private readonly chunkHandlers: Readonly<Record<string, (chunk: ConversationGenerationTransportChunk) => void>> = {
    'text-delta': (chunk) => {
      if (chunk.type === 'text-delta') this.handleNonEmptyDelta('text', chunk.text);
    },
    'reasoning-delta': (chunk) => {
      if (chunk.type === 'reasoning-delta') this.handleNonEmptyDelta('reasoning', chunk.text);
    },
    'tool-call': (chunk) => {
      if (chunk.type === 'tool-call') this.renderToolCall(chunk.toolName, chunk.input, chunk.toolCallId);
    },
    'tool-result': (chunk) => {
      if (chunk.type === 'tool-result') this.renderToolResult(chunk.toolName, chunk.output, chunk.toolCallId);
    },
    'tool-error': (chunk) => {
      if (chunk.type === 'tool-error') this.renderToolError(chunk.toolName, chunk.error, chunk.toolCallId);
    },
    'finish-step': (chunk) => {
      if (chunk.type !== 'finish-step') return;
      const parsed = normalizeUsage(chunk.usage);
      if (parsed) addUsage(this.stepUsage, parsed);
    },
    finish: (chunk) => {
      if (chunk.type !== 'finish') return;
      const parsed = normalizeUsage(chunk.totalUsage);
      if (parsed) this.finishUsage = parsed;
    },
    error: (chunk) => {
      if (chunk.type === 'error') this.renderChunkError(chunk.error);
    },
    'generation-interrupted': (chunk) => {
      if (chunk.type === 'generation-interrupted') this.renderChunkInterrupted(chunk.code, chunk.message);
    },
    'provider-fallback': (chunk) => {
      if (chunk.type === 'provider-fallback') this.renderChunkFallback(chunk.from, chunk.to, chunk.reason);
    },
    'context-compacted': (chunk) => {
      if (chunk.type === 'context-compacted') this.renderChunkCompacted(chunk.checkpoint.tokensBefore, chunk.checkpoint.tokensAfter);
    },
  };

  onChunk(chunk: ConversationGenerationTransportChunk): void {
    this.chunkHandlers[chunk.type]?.(chunk);
  }

  flush(): void {
    this.flushPendingLinePrefix();
    if (this.lineStyleActive) {
      this.writeRaw(ANSI.reset);
      this.lineStyleActive = false;
    }
    if (this.inReasoning) {
      this.inReasoning = false;
    }
  }

  getTurnSummary(override: RenderTurnFooterOverride = {}): TerminalTurnSummary {
    const usage = mergeUsageSummary(this.finishUsage ?? this.stepUsage, override.usage);
    const durationMs = override.durationMs ?? Math.max(0, Date.now() - this.turnStartedAtMs);
    const model = override.model !== undefined ? override.model : this.activeModel;
    const status = override.status ?? this.turnStatus;

    return {
      model,
      durationMs,
      usage,
      toolCalls: this.toolCalls.map((call) => ({ ...call })),
      toolCallCount: this.toolCalls.length,
      toolErrorCount: this.toolErrorCount,
      text: this.accumulatedText,
      status,
    };
  }

  renderTurnFooter(override: RenderTurnFooterOverride = {}): TerminalTurnSummary {
    this.flush();
    if (this.wroteAnyOutput && !this.atLineStart) {
      this.writeRaw('\n');
      this.atLineStart = true;
    }

    const summary = this.getTurnSummary(override);
    const parts: string[] = [];
    if (summary.status !== 'completed') {
      parts.push(summary.status);
    }
    if (summary.model) {
      parts.push(`model: ${summary.model}`);
    }
    parts.push(`in: ${summary.usage.inputTokens}`);
    parts.push(`cached: ${summary.usage.cachedInputTokens}`);
    parts.push(`out: ${summary.usage.outputTokens}`);
    parts.push(formatDurationMs(summary.durationMs));

    const footerLine = `[${parts.join(' | ')}]`;
    const styledFooter = summary.status === 'cancelled' ? this.formatYellow(footerLine) : this.formatGray(footerLine);
    this.writeRaw(`${styledFooter}\n`);
    this.atLineStart = true;
    return summary;
  }

  private writeRaw(text: string): void {
    if (!text) return;
    this.stdout.write(text);
    this.wroteAnyOutput = true;
  }

  private prepareBlockLine(): void {
    this.flush();
    if (this.wroteAnyOutput && !this.atLineStart) {
      this.writeRaw('\n');
      this.atLineStart = true;
    }
  }

  private renderReasoningDelta(text: string): void {
    if (!this.showReasoning) {
      if (!this.reasoningIndicatorPrinted) {
        this.prepareBlockLine();
        this.writeRaw(`${this.formatDim('[thinking...]')}\n`);
        this.atLineStart = true;
        this.reasoningIndicatorPrinted = true;
      }
      return;
    }

    if (!this.inReasoning) {
      this.prepareBlockLine();
      this.writeRaw(this.formatDim('[thinking] '));
      this.inReasoning = true;
      this.atLineStart = false;
    }

    if (this.colorEnabled) {
      const parts = text.split('\n');
      for (let idx = 0; idx < parts.length; idx++) {
        if (parts[idx]) {
          this.writeRaw(this.formatDim(parts[idx]));
        }
        if (idx < parts.length - 1) {
          this.writeRaw('\n');
        }
      }
    } else {
      this.writeRaw(text);
    }
    this.atLineStart = text.endsWith('\n');
  }

  private renderTextDelta(text: string): void {
    if (this.inReasoning) {
      this.inReasoning = false;
      if (!this.atLineStart) {
        this.writeRaw('\n');
        this.atLineStart = true;
      }
    }
    this.reasoningIndicatorPrinted = false;
    this.accumulatedText += text;

    if (!this.colorEnabled) {
      this.writeRaw(text);
      this.atLineStart = text.endsWith('\n');
      return;
    }

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      this.processStyledChar(ch);
    }
  }

  private processEmptyLineStartChar(ch: string): void {
    if (ch === '`' || (!this.inCodeFence && ch === '#')) {
      this.pendingLinePrefix = ch;
      return;
    }
    if (ch === '\n') {
      this.writeRaw('\n');
      this.atLineStart = true;
      return;
    }
    this.startNormalOrCodeLine();
    this.writeRaw(ch);
    this.atLineStart = false;
  }

  private processBacktickPrefixChar(ch: string, candidate: string): void {
    if (candidate === '```') {
      this.pendingLinePrefix = '';
      this.inCodeFence = !this.inCodeFence;
      this.lineStyleActive = true;
      this.writeRaw(`${ANSI.dim}${ANSI.cyan}\`\`\``);
      this.atLineStart = false;
      return;
    }
    if (ch === '`' && candidate.length < 3) {
      this.pendingLinePrefix = candidate;
      return;
    }
    this.flushPendingLinePrefix();
    this.processNonLineStartChar(ch);
  }

  private processHeadingPrefixChar(ch: string, candidate: string): void {
    if (ch === '#' && candidate.length <= 6) {
      this.pendingLinePrefix = candidate;
      return;
    }
    if (ch === ' ') {
      this.pendingLinePrefix = '';
      this.lineStyleActive = true;
      this.writeRaw(`${ANSI.bold}${ANSI.cyan}${candidate}`);
      this.atLineStart = false;
      return;
    }
    this.flushPendingLinePrefix();
    this.processNonLineStartChar(ch);
  }

  private processStyledChar(ch: string): void {
    if (!this.atLineStart) {
      this.processNonLineStartChar(ch);
      return;
    }
    if (this.pendingLinePrefix.length === 0) {
      this.processEmptyLineStartChar(ch);
      return;
    }
    const candidate = this.pendingLinePrefix + ch;
    if (this.pendingLinePrefix[0] === '`') {
      this.processBacktickPrefixChar(ch, candidate);
      return;
    }
    if (this.pendingLinePrefix[0] === '#') {
      this.processHeadingPrefixChar(ch, candidate);
      return;
    }
    this.processNonLineStartChar(ch);
  }

  private startNormalOrCodeLine(): void {
    if (this.inCodeFence && !this.lineStyleActive) {
      this.writeRaw(ANSI.cyan);
      this.lineStyleActive = true;
    }
  }

  private flushPendingLinePrefix(): void {
    if (!this.pendingLinePrefix) return;
    const prefix = this.pendingLinePrefix;
    this.pendingLinePrefix = '';
    this.startNormalOrCodeLine();
    this.writeRaw(prefix);
    this.atLineStart = false;
  }

  private processNonLineStartChar(ch: string): void {
    if (ch === '\n') {
      if (this.lineStyleActive) {
        this.writeRaw(`${ANSI.reset}\n`);
        this.lineStyleActive = false;
      } else {
        this.writeRaw('\n');
      }
      this.atLineStart = true;
      return;
    }
    this.writeRaw(ch);
    this.atLineStart = false;
  }

  private renderToolCall(toolName: string, input: unknown, toolCallId?: string): void {
    this.reasoningIndicatorPrinted = false;
    this.prepareBlockLine();

    const compactArgs = formatCompactToolArgs(input, 100);
    const record: TerminalToolRecord = {
      toolCallId,
      toolName,
      compactArgs,
    };
    const recordIndex = this.toolCalls.length;
    this.toolCalls.push(record);

    const activeState: ActiveToolCallState = {
      toolName,
      startedAtMs: Date.now(),
      recordIndex,
    };
    if (toolCallId) {
      this.activeTools.set(toolCallId, activeState);
    }
    this.fallbackToolStack.push(activeState);

    const prefix = this.style(`${ANSI.bold}${ANSI.cyan}`, `▸ tool ${toolName}`);
    const argsPart = this.formatDim(`(${compactArgs})`);
    this.writeRaw(`${prefix}${argsPart}\n`);
    this.atLineStart = true;
  }

  private popActiveTool(toolCallId?: string): ActiveToolCallState | undefined {
    if (toolCallId) {
      const matched = this.activeTools.get(toolCallId);
      if (matched) {
        this.activeTools.delete(toolCallId);
        const stackIdx = this.fallbackToolStack.indexOf(matched);
        if (stackIdx >= 0) this.fallbackToolStack.splice(stackIdx, 1);
        return matched;
      }
    }
    return this.fallbackToolStack.pop();
  }

  private renderToolResult(toolName: string | undefined, output: unknown, toolCallId?: string): void {
    this.prepareBlockLine();
    const active = this.popActiveTool(toolCallId);
    const resolvedName = toolName || active?.toolName || 'tool';
    const durationMs = active ? Math.max(0, Date.now() - active.startedAtMs) : 0;
    const preview = formatCompactToolPreview(output, 80);

    if (active) {
      const record = this.toolCalls[active.recordIndex];
      if (record) {
        record.durationMs = durationMs;
        record.ok = true;
        record.summary = preview;
      }
    }

    const mark = this.formatGreen('✓');
    const detail = this.formatDim(`(${formatDurationMs(durationMs)} / ${preview})`);
    this.writeRaw(`${mark} ${resolvedName} ${detail}\n`);
    this.atLineStart = true;
  }

  private renderToolError(toolName: string | undefined, error: unknown, toolCallId?: string): void {
    this.prepareBlockLine();
    this.toolErrorCount += 1;
    const active = this.popActiveTool(toolCallId);
    const resolvedName = toolName || active?.toolName || 'tool';
    const durationMs = active ? Math.max(0, Date.now() - active.startedAtMs) : 0;
    const summary = formatErrorSummary(error, 120);

    if (active) {
      const record = this.toolCalls[active.recordIndex];
      if (record) {
        record.durationMs = durationMs;
        record.ok = false;
        record.summary = summary;
      }
    }

    const mark = this.formatRed('✗');
    this.writeRaw(`${mark} ${resolvedName}: ${summary}\n`);
    this.atLineStart = true;
  }
}
