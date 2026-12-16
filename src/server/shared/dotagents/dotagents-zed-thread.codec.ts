import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';

export type ZedToolCallStatus = 'Pending' | 'Waiting for confirmation' | 'In Progress' | 'Paused' | 'Completed' | 'Failed' | 'Rejected' | 'Canceled';

export type ZedCompactionStatus = 'In Progress' | 'Completed' | 'Failed' | 'Canceled';

export interface ZedMessageFormatInput {
  role: MessageRole | string;
  content: string | Array<Record<string, unknown>>;
  streamParts?: Array<Record<string, unknown>> | null;
  lifecycle?: string | null;
  author?: string | null;
  agent?: string | null;
  station?: string | null;
}

export interface ZedParsedMessage {
  role: MessageRole;
  content: string;
  streamParts?: Array<Record<string, unknown>>;
  author?: string | null;
  station?: string | null;
}

export interface ZedParsedCompaction {
  status: ZedCompactionStatus | string;
  summary: string;
  error?: string | null;
}

export interface ParsedZedThread {
  title: string | null;
  leadingContext: string;
  messages: ZedParsedMessage[];
  compactions: ZedParsedCompaction[];
}

const TERMINAL_TOOL_HINT = /(?:^|[_-])(terminal|shell|bash|zsh|sh|command|cmd|exec|run)(?:$|[_-])/i;
const ZED_TOOL_CALL_HEADER_RE = /^\*\*Tool Call:\s*(.+?)\*\*\s*$/;
const ZED_TOOL_STATUS_RE = /^Status:\s*(.+?)\s*$/;
const ZED_COMPACTION_HEADING_RE = /^##\s+Context Compaction(?:\s+\(([^)]+)\))?\s*$/;
const ZED_USER_HEADING_RE = /^##\s+User(?:\s*\(([^)]+)\))?(?:\s+—\s+.*)?\s*$/;
const ZED_ASSISTANT_HEADING_RE = /^##\s+Assistant(?:\s*\(([^)]+)\))?(?:\s+—\s+(.+?))?\s*$/;
const ZED_SYSTEM_HEADING_RE = /^##\s+System(?:\s+—\s+.*)?\s*$/;
const ZED_TOOL_HEADING_RE = /^##\s+Tool(?:\s+—\s+.*)?\s*$/;
const ZED_SESSION_HEADING_RE = /^##\s+(?:Message\s+(?:from|to)\s+.+|Session message)\s*$/;
const ZED_INPUT_REQUESTED_HEADING_RE = /^##\s+Input Requested\s*$/;

export function safeMarkdownFence(text: string): string {
  let maxRun = 2;
  for (const match of text.matchAll(/`+/g)) {
    if (match[0].length > maxRun) {
      maxRun = match[0].length;
    }
  }
  return '`'.repeat(maxRun + 1);
}

interface FenceState {
  char: '`' | '~';
  length: number;
}

export function updateFenceState(line: string, current: FenceState | null): FenceState | null {
  const trimmed = line.trimStart();
  if (!current) {
    const openMatch = trimmed.match(/^(`{3,}|~{3,})/);
    if (!openMatch?.[1]) return null;
    const marker = openMatch[1];
    const char = marker[0] as '`' | '~';
    // Backtick info strings cannot contain backticks in CommonMark
    if (char === '`' && trimmed.slice(marker.length).includes('`')) return null;
    return { char, length: marker.length };
  }
  const closeMatch = trimmed.match(/^(`{3,}|~{3,})\s*$/);
  if (closeMatch?.[1] && closeMatch[1][0] === current.char && closeMatch[1].length >= current.length) {
    return null;
  }
  return current;
}

function isZedTopLevelBoundaryLine(trimmed: string): boolean {
  return (
    ZED_USER_HEADING_RE.test(trimmed) ||
    ZED_ASSISTANT_HEADING_RE.test(trimmed) ||
    ZED_SYSTEM_HEADING_RE.test(trimmed) ||
    ZED_TOOL_HEADING_RE.test(trimmed) ||
    ZED_SESSION_HEADING_RE.test(trimmed) ||
    ZED_INPUT_REQUESTED_HEADING_RE.test(trimmed) ||
    ZED_COMPACTION_HEADING_RE.test(trimmed) ||
    ZED_TOOL_CALL_HEADER_RE.test(trimmed) ||
    trimmed === '<thinking>' ||
    trimmed === '</thinking>'
  );
}

function containsUnfencedZedBoundary(text: string): boolean {
  let fence: FenceState | null = null;
  for (const line of text.replaceAll('\r\n', '\n').split('\n')) {
    const nextFence = updateFenceState(line, fence);
    const wasInFence = fence !== null;
    fence = nextFence;
    if (wasInFence || fence !== null) continue;
    if (isZedTopLevelBoundaryLine(line.trim())) return true;
  }
  return false;
}

export function formatZedRoleHeading(role: string, agentLabel?: string | null, stationLabel?: string | null): string {
  const label = agentLabel?.trim();
  const station = stationLabel?.trim();
  if (role === MessageRole.USER) return '## User';
  if (role === MessageRole.ASSISTANT) {
    const base = label ? `## Assistant (\`${label}\`)` : '## Assistant';
    return station ? `${base} — ${station}` : base;
  }
  if (role === MessageRole.SYSTEM) return '## System';
  if (role === MessageRole.TOOL) return '## Tool';
  return `## ${role}`;
}

export function formatUserContentAsZedMarkdown(content: string | Array<Record<string, unknown>>): string {
  if (typeof content === 'string') return content.trimEnd();
  const blocks: string[] = [];
  for (const part of content) {
    if (part.type === 'text' && typeof part.text === 'string') {
      const trimmed = part.text.trimEnd();
      if (trimmed.length > 0) blocks.push(trimmed);
      continue;
    }
    if (part.type === 'image' || (part.type === 'file' && typeof part.mediaType === 'string' && part.mediaType.startsWith('image/'))) {
      const label = (typeof part.name === 'string' && part.name.trim()) || (typeof part.path === 'string' && part.path.trim()) || '';
      blocks.push(label ? `\`Image: ${label}\`` : '`Image`');
      continue;
    }
    if (part.type === 'file') {
      const name = (typeof part.name === 'string' && part.name.trim()) || (typeof part.path === 'string' && part.path.trim()) || 'file';
      const target = (typeof part.path === 'string' && part.path.trim()) || (typeof part.url === 'string' && part.url.trim()) || '';
      blocks.push(target ? `[@${name}](${target})` : `\`${name}\``);
    }
  }
  return blocks.join('\n\n');
}

export function formatToolOutputAsZedMarkdown(output: unknown, toolName?: string): string {
  if (output === undefined || output === null) return '';

  if (typeof output === 'string') {
    const trimmed = output.trimEnd();
    if (!trimmed) return '';
    if (toolName && TERMINAL_TOOL_HINT.test(toolName) && !trimmed.startsWith('Terminal:') && !trimmed.startsWith('```')) {
      const fence = safeMarkdownFence(trimmed);
      return `Terminal:\n${fence}\n${trimmed}\n${fence}`;
    }
    if (containsUnfencedZedBoundary(trimmed)) {
      const fence = safeMarkdownFence(trimmed);
      return `${fence}\n${trimmed}\n${fence}`;
    }
    return trimmed;
  }

  if (typeof output === 'object' && !Array.isArray(output)) {
    const record = output as Record<string, unknown>;
    if (typeof record.diff === 'string' && record.diff.trim().length > 0) {
      const pathLabel =
        (typeof record.path === 'string' && record.path.trim()) ||
        (typeof record.filePath === 'string' && record.filePath.trim()) ||
        (typeof record.file === 'string' && record.file.trim()) ||
        'changes';
      const body = record.diff.trimEnd();
      const fence = safeMarkdownFence(body);
      return `Diff: ${pathLabel}\n${fence}\n${body}\n${fence}`;
    }
    if (typeof record.stdout === 'string' || typeof record.stderr === 'string') {
      const sections: string[] = [];
      if (typeof record.stdout === 'string' && record.stdout.trimEnd()) sections.push(record.stdout.trimEnd());
      if (typeof record.stderr === 'string' && record.stderr.trimEnd()) sections.push(record.stderr.trimEnd());
      if (typeof record.exitCode === 'number' && record.exitCode !== 0) {
        sections.push(`[exit code: ${record.exitCode}]`);
      }
      const combined = sections.join('\n');
      if (combined) {
        const fence = safeMarkdownFence(combined);
        return `Terminal:\n${fence}\n${combined}\n${fence}`;
      }
    }
  }

  const json = JSON.stringify(output, null, 2);
  if (!json) return '';
  const fence = safeMarkdownFence(json);
  return `${fence}json\n${json}\n${fence}`;
}

function hasMeaningfulToolInput(input: unknown): boolean {
  if (input === undefined || input === null) return false;
  if (typeof input === 'string') return input.trim().length > 0;
  if (Array.isArray(input)) return input.length > 0;
  if (typeof input === 'object') return Object.keys(input as Record<string, unknown>).length > 0;
  return true;
}

function formatToolInputAsZedMarkdown(input: unknown): string {
  if (!hasMeaningfulToolInput(input)) return '';
  if (typeof input === 'string') {
    const trimmed = input.trimEnd();
    const fence = safeMarkdownFence(trimmed);
    return `Input:\n${fence}\n${trimmed}\n${fence}`;
  }
  const json = JSON.stringify(input, null, 2);
  if (!json) return '';
  const fence = safeMarkdownFence(json);
  return `Input:\n${fence}json\n${json}\n${fence}`;
}

export function formatToolCallAsZedMarkdown(input: { name: string; status: ZedToolCallStatus; input?: unknown; output?: unknown }): string {
  const safeName = input.name.replaceAll('\n', ' ').trim() || 'tool';
  const header = `**Tool Call: ${safeName}**\nStatus: ${input.status}`;
  const renderedInput = formatToolInputAsZedMarkdown(input.input);
  const renderedOutput = formatToolOutputAsZedMarkdown(input.output, safeName);
  const sections = [header];
  if (renderedInput) sections.push(renderedInput);
  if (renderedOutput) {
    if (renderedInput && !renderedOutput.startsWith('Terminal:') && !renderedOutput.startsWith('Diff:')) {
      sections.push(`Output:\n${renderedOutput}`);
    } else {
      sections.push(renderedOutput);
    }
  }
  return sections.join('\n\n');
}

function statusForUnresolvedToolCall(lifecycle?: string | null): ZedToolCallStatus {
  if (lifecycle === 'cancelled') return 'Canceled';
  if (lifecycle === 'failed') return 'Failed';
  return 'Pending';
}

function extractPlainContentText(content: string | Array<Record<string, unknown>>): string {
  if (typeof content === 'string') return content.trimEnd();
  const blocks: string[] = [];
  for (const part of content) {
    if (part.type === 'text' && typeof part.text === 'string' && part.text.trim()) {
      blocks.push(part.text.trimEnd());
    } else if (part.type === 'reasoning' && typeof part.text === 'string' && part.text.trim()) {
      blocks.push(`<thinking>\n${part.text.trimEnd()}\n</thinking>`);
    } else if (part.type === 'tool-call' && typeof part.toolName === 'string') {
      blocks.push(formatToolCallAsZedMarkdown({ name: part.toolName, status: 'Completed', input: part.input ?? part.args }));
    } else if (part.type === 'tool-result' && typeof part.toolName === 'string') {
      blocks.push(formatToolCallAsZedMarkdown({ name: part.toolName, status: 'Completed', output: part.output }));
    } else if (part.type === 'tool-error' && typeof part.toolName === 'string') {
      blocks.push(formatToolCallAsZedMarkdown({ name: part.toolName, status: 'Failed', output: part.error }));
    }
  }
  return blocks.join('\n\n');
}

export function formatAssistantBodyAsZedMarkdown(input: {
  content: string | Array<Record<string, unknown>>;
  streamParts?: Array<Record<string, unknown>> | null;
  lifecycle?: string | null;
}): string {
  const parts = input.streamParts;
  if (!Array.isArray(parts) || parts.length === 0) {
    return extractPlainContentText(input.content);
  }

  // Pre-scan tool calls & outcomes so refined tool-call events coalesce into a single Zed block
  interface ToolEntry {
    name: string;
    status: ZedToolCallStatus;
    input?: unknown;
    output?: unknown;
    emitted: boolean;
  }
  const toolById = new Map<string, ToolEntry>();
  let syntheticToolCounter = 0;

  for (const part of parts) {
    if (part.type === 'tool-call') {
      const id = typeof part.toolCallId === 'string' && part.toolCallId ? part.toolCallId : `__anon_${++syntheticToolCounter}`;
      const name = typeof part.toolName === 'string' && part.toolName.trim() ? part.toolName.trim() : 'tool';
      const callInput = part.input ?? part.args;
      const existing = toolById.get(id);
      if (existing) {
        existing.name = name;
        if (hasMeaningfulToolInput(callInput)) existing.input = callInput;
      } else {
        toolById.set(id, {
          name,
          status: statusForUnresolvedToolCall(input.lifecycle),
          ...(hasMeaningfulToolInput(callInput) ? { input: callInput } : {}),
          emitted: false,
        });
      }
    } else if (part.type === 'tool-result' || part.type === 'tool-output-available') {
      const id = typeof part.toolCallId === 'string' && part.toolCallId ? part.toolCallId : `__anon_${++syntheticToolCounter}`;
      const name = typeof part.toolName === 'string' && part.toolName.trim() ? part.toolName.trim() : (toolById.get(id)?.name ?? 'tool');
      const existing = toolById.get(id);
      if (existing) {
        existing.name = name;
        existing.status = 'Completed';
        existing.output = part.output;
      } else {
        toolById.set(id, { name, status: 'Completed', output: part.output, emitted: false });
      }
    } else if (part.type === 'tool-error' || part.type === 'tool-output-error' || part.type === 'tool-output-denied') {
      const id = typeof part.toolCallId === 'string' && part.toolCallId ? part.toolCallId : `__anon_${++syntheticToolCounter}`;
      const name = typeof part.toolName === 'string' && part.toolName.trim() ? part.toolName.trim() : (toolById.get(id)?.name ?? 'tool');
      const status: ZedToolCallStatus = part.type === 'tool-output-denied' ? 'Rejected' : 'Failed';
      const errOutput = part.error ?? part.output;
      const existing = toolById.get(id);
      if (existing) {
        existing.name = name;
        existing.status = status;
        existing.output = errOutput;
      } else {
        toolById.set(id, { name, status, output: errOutput, emitted: false });
      }
    }
  }

  const blocks: string[] = [];
  let thinkingBuf = '';
  let textBuf = '';
  let emittedText = false;
  let afterToolCall = false;
  let anonReplayCounter = 0;

  const pushAssistantContinuationIfNeeded = () => {
    if (afterToolCall) {
      blocks.push('## Assistant');
      afterToolCall = false;
    }
  };

  const flushThinking = () => {
    const trimmed = thinkingBuf.trim();
    thinkingBuf = '';
    if (trimmed) {
      pushAssistantContinuationIfNeeded();
      blocks.push(`<thinking>\n${trimmed}\n</thinking>`);
    }
  };

  const flushText = () => {
    const trimmed = textBuf.trim();
    textBuf = '';
    if (trimmed) {
      emittedText = true;
      pushAssistantContinuationIfNeeded();
      blocks.push(trimmed);
    }
  };

  for (const part of parts) {
    const type = part.type;
    if ((type === 'reasoning-delta' || type === 'reasoning') && typeof part.text === 'string') {
      flushText();
      thinkingBuf += part.text;
      continue;
    }
    if ((type === 'text-delta' || type === 'text') && typeof part.text === 'string') {
      flushThinking();
      textBuf += part.text;
      continue;
    }
    if (
      type === 'tool-call' ||
      type === 'tool-result' ||
      type === 'tool-output-available' ||
      type === 'tool-error' ||
      type === 'tool-output-error' ||
      type === 'tool-output-denied'
    ) {
      flushThinking();
      flushText();
      const id = typeof part.toolCallId === 'string' && part.toolCallId ? part.toolCallId : `__anon_${++anonReplayCounter}`;
      const entry = toolById.get(id);
      if (entry && !entry.emitted) {
        entry.emitted = true;
        blocks.push(formatToolCallAsZedMarkdown({ name: entry.name, status: entry.status, input: entry.input, output: entry.output }));
        afterToolCall = true;
      }
      continue;
    }
    if (type === 'acp-user-prompt' && Array.isArray(part.questions)) {
      flushThinking();
      flushText();
      const prompts = part.questions
        .map((q) => (q && typeof q === 'object' && typeof (q as Record<string, unknown>).prompt === 'string' ? (q as Record<string, unknown>).prompt : null))
        .filter((value): value is string => Boolean(value));
      if (prompts.length > 0) {
        blocks.push(`**Input Requested:** ${prompts.join(' / ')}`);
      }
    }
  }

  flushThinking();
  flushText();

  if (!emittedText) {
    const fallbackText = extractPlainContentText(input.content).trim();
    if (fallbackText) {
      pushAssistantContinuationIfNeeded();
      blocks.push(fallbackText);
    }
  }

  return blocks.join('\n\n');
}

export function formatMessageBodyAsZedMarkdown(message: ZedMessageFormatInput): string {
  if (message.role === MessageRole.USER) {
    return formatUserContentAsZedMarkdown(message.content);
  }
  if (message.role === MessageRole.ASSISTANT) {
    return formatAssistantBodyAsZedMarkdown({
      content: message.content,
      streamParts: message.streamParts,
      lifecycle: message.lifecycle,
    });
  }
  return extractPlainContentText(message.content);
}

export function formatMessageAsZedMarkdown(message: ZedMessageFormatInput, options?: { includeAgentInHeading?: boolean }): string {
  const agentLabel = options?.includeAgentInHeading ? (message.agent ?? message.author ?? null) : null;
  const stationLabel = options?.includeAgentInHeading ? (message.station ?? null) : null;
  const heading = formatZedRoleHeading(message.role, agentLabel, stationLabel);
  const body = formatMessageBodyAsZedMarkdown(message);
  if (!body.trim()) return `${heading}\n\n`;
  return `${heading}\n\n${body.trimEnd()}\n\n`;
}

export function formatCompactionAsZedMarkdown(compaction: { summary: string; status?: ZedCompactionStatus; error?: string | null }): string {
  const status = compaction.status ?? 'Completed';
  const parts = [`## Context Compaction (${status})`, compaction.summary.trim()];
  if (compaction.error?.trim()) {
    parts.push(`**Error:** ${compaction.error.trim()}`);
  }
  return `${parts.join('\n\n')}\n\n`;
}

/**
 * Incremental O(1)-memory Zed Markdown formatter for journal-backed streaming exports.
 * Mirrors `formatAssistantBodyAsZedMarkdown` without buffering the entire transcript in memory.
 */
export function createZedJournalStreamFormatter(options: { role: string; lifecycle?: string | null; fallbackContent?: string }) {
  let inThinking = false;
  let emittedContent = false;
  let emittedText = false;
  let needsSeparator = false;
  let afterToolCall = false;
  const pendingTools = new Map<string, { name: string; input?: unknown }>();

  const openHeader = (): string => `${formatZedRoleHeading(options.role)}\n\n`;

  const closeThinking = (): string => {
    if (!inThinking) return '';
    inThinking = false;
    needsSeparator = true;
    return '\n</thinking>';
  };

  const pushPart = (part: Record<string, unknown>): string => {
    const type = part.type;
    let out = '';

    if ((type === 'reasoning-delta' || type === 'reasoning') && typeof part.text === 'string' && part.text.length > 0) {
      if (!inThinking) {
        if (needsSeparator) out += '\n\n';
        if (afterToolCall) {
          out += '## Assistant\n\n';
          afterToolCall = false;
        }
        out += '<thinking>\n';
        inThinking = true;
        needsSeparator = false;
      }
      emittedContent = true;
      out += part.text;
      return out;
    }

    if ((type === 'text-delta' || type === 'text') && typeof part.text === 'string' && part.text.length > 0) {
      out += closeThinking();
      if (needsSeparator) {
        out += '\n\n';
        needsSeparator = false;
      }
      if (afterToolCall) {
        out += '## Assistant\n\n';
        afterToolCall = false;
      }
      emittedContent = true;
      emittedText = true;
      out += part.text;
      return out;
    }

    if (type === 'tool-call') {
      const id = typeof part.toolCallId === 'string' && part.toolCallId ? part.toolCallId : `anon_${pendingTools.size + 1}`;
      const name = typeof part.toolName === 'string' && part.toolName.trim() ? part.toolName.trim() : 'tool';
      const callInput = part.input ?? part.args;
      pendingTools.set(id, { name, ...(hasMeaningfulToolInput(callInput) ? { input: callInput } : {}) });
      return '';
    }

    if (type === 'tool-result' || type === 'tool-output-available' || type === 'tool-error' || type === 'tool-output-error' || type === 'tool-output-denied') {
      out += closeThinking();
      const id = typeof part.toolCallId === 'string' ? part.toolCallId : '';
      const stored = id ? pendingTools.get(id) : undefined;
      if (id) pendingTools.delete(id);
      const name = (typeof part.toolName === 'string' && part.toolName.trim()) || stored?.name || 'tool';
      const status: ZedToolCallStatus =
        type === 'tool-output-denied' ? 'Rejected' : type === 'tool-error' || type === 'tool-output-error' ? 'Failed' : 'Completed';
      const payload = type === 'tool-error' || type === 'tool-output-error' || type === 'tool-output-denied' ? (part.error ?? part.output) : part.output;
      if (emittedContent || needsSeparator) out += '\n\n';
      out += formatToolCallAsZedMarkdown({ name, status, input: stored?.input, output: payload });
      emittedContent = true;
      needsSeparator = true;
      afterToolCall = true;
      return out;
    }

    return '';
  };

  const finish = (): string => {
    let out = closeThinking();
    const fallbackStatus = statusForUnresolvedToolCall(options.lifecycle);
    for (const [, stored] of pendingTools) {
      if (emittedContent || needsSeparator) out += '\n\n';
      out += formatToolCallAsZedMarkdown({ name: stored.name, status: fallbackStatus, input: stored.input });
      emittedContent = true;
      needsSeparator = true;
      afterToolCall = true;
    }
    pendingTools.clear();
    if (!emittedText && options.fallbackContent?.trim()) {
      if (emittedContent || needsSeparator) out += '\n\n';
      if (afterToolCall) {
        out += '## Assistant\n\n';
        afterToolCall = false;
      }
      out += options.fallbackContent.trimEnd();
      emittedContent = true;
    }
    return `${out}\n\n`;
  };

  return { openHeader, pushPart, finish };
}

// ---------------------------------------------------------------------------
// Parser: Pure Zed Markdown -> Structured Lilka messages & compactions
// ---------------------------------------------------------------------------

function parseToolBodyInputAndOutput(raw: string): { input: unknown; outputRaw: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { input: {}, outputRaw: '' };

  const bodyLines = trimmed.split('\n');
  if (bodyLines[0]?.trim() !== 'Input:') {
    if (bodyLines[0]?.trim() === 'Output:' || bodyLines[0]?.trim() === 'Result:') {
      return { input: {}, outputRaw: bodyLines.slice(1).join('\n').trim() };
    }
    return { input: {}, outputRaw: trimmed };
  }

  let localFence: FenceState | null = null;
  let sawInputFence = false;
  const inputLines: string[] = [];
  let outputStartIdx = bodyLines.length;

  for (let idx = 1; idx < bodyLines.length; idx += 1) {
    const currentLine = bodyLines[idx]!;
    const currentTrimmed = currentLine.trim();
    const nextFence = updateFenceState(currentLine, localFence);
    const wasInFence = localFence !== null;
    localFence = nextFence;

    if (wasInFence && localFence === null) {
      sawInputFence = true;
      inputLines.push(currentLine);
      continue;
    }
    if (!wasInFence && localFence === null) {
      if (
        currentTrimmed === 'Output:' ||
        currentTrimmed === 'Result:' ||
        currentTrimmed.startsWith('Terminal:') ||
        currentTrimmed.startsWith('Diff:') ||
        currentTrimmed.startsWith('Error:')
      ) {
        outputStartIdx = idx;
        break;
      }
      if (sawInputFence && currentTrimmed !== '') {
        outputStartIdx = idx;
        break;
      }
    }
    inputLines.push(currentLine);
  }

  const parsedInput = parseToolOutputPayload(inputLines.join('\n').trim());
  let remaining = bodyLines.slice(outputStartIdx).join('\n').trim();
  if (remaining.startsWith('Output:\n')) remaining = remaining.slice('Output:\n'.length).trim();
  else if (remaining === 'Output:') remaining = '';
  else if (remaining.startsWith('Result:\n')) remaining = remaining.slice('Result:\n'.length).trim();
  else if (remaining === 'Result:') remaining = '';

  return {
    input: parsedInput !== undefined ? parsedInput : {},
    outputRaw: remaining,
  };
}

function parseToolOutputPayload(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const jsonFenceMatch = trimmed.match(/^(`{3,})json\s*\n([\s\S]*?)\n\1\s*$/);
  if (jsonFenceMatch?.[2]) {
    try {
      return JSON.parse(jsonFenceMatch[2]);
    } catch {
      return trimmed;
    }
  }
  const plainFenceMatch = trimmed.match(/^(`{3,})\s*\n([\s\S]*?)\n\1\s*$/);
  if (plainFenceMatch?.[2] !== undefined) {
    return plainFenceMatch[2];
  }
  return trimmed;
}

function isFailedToolStatus(status: string): boolean {
  const normalized = status.trim().toLowerCase();
  return normalized === 'failed' || normalized === 'rejected' || normalized === 'canceled' || normalized === 'cancelled';
}

function parseAssistantBodyBlocks(
  body: string,
  toolCounter: { count: number },
): {
  content: string;
  streamParts?: Array<Record<string, unknown>>;
} {
  const lines = body.replaceAll('\r\n', '\n').split('\n');
  const streamParts: Array<Record<string, unknown>> = [];
  const textSections: string[] = [];

  let fence: FenceState | null = null;
  let mode: 'text' | 'thinking' | 'tool' = 'text';
  let buffer: string[] = [];
  let activeToolName = '';
  let activeToolStatus = 'Completed';
  let expectingToolStatus = false;
  let toolSawClosedFence = false;
  let toolBlankAfterClosedFence = false;

  const flush = () => {
    if (mode === 'text') {
      const text = buffer.join('\n').trim();
      if (text) {
        textSections.push(text);
        streamParts.push({ type: 'text-delta', text });
      }
    } else if (mode === 'thinking') {
      const text = buffer.join('\n').trim();
      if (text) {
        streamParts.push({ type: 'reasoning-delta', text });
      }
    } else if (mode === 'tool') {
      const toolCallId = `zed_tc_${++toolCounter.count}`;
      const { input: parsedToolInput, outputRaw } = parseToolBodyInputAndOutput(buffer.join('\n'));
      streamParts.push({
        type: 'tool-call',
        toolCallId,
        toolName: activeToolName,
        input: parsedToolInput,
      });
      if (isFailedToolStatus(activeToolStatus)) {
        streamParts.push({
          type: 'tool-error',
          toolCallId,
          toolName: activeToolName,
          error: outputRaw || activeToolStatus,
        });
      } else if (outputRaw || activeToolStatus.toLowerCase() === 'completed') {
        streamParts.push({
          type: 'tool-result',
          toolCallId,
          toolName: activeToolName,
          output: parseToolOutputPayload(outputRaw) ?? '',
        });
      }
    }
    buffer = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();

    if (mode === 'thinking') {
      if (trimmed === '</thinking>') {
        flush();
        mode = 'text';
        continue;
      }
      buffer.push(line);
      continue;
    }

    const nextFence = updateFenceState(line, fence);
    const wasInFence = fence !== null;
    fence = nextFence;

    if (mode === 'tool' && wasInFence && fence === null) {
      toolSawClosedFence = true;
      toolBlankAfterClosedFence = false;
    }

    if (!wasInFence && fence === null) {
      if (mode === 'tool' && toolSawClosedFence) {
        if (trimmed === '') {
          toolBlankAfterClosedFence = true;
        } else if (
          trimmed.startsWith('Input:') ||
          trimmed.startsWith('Diff:') ||
          trimmed.startsWith('Terminal:') ||
          trimmed.startsWith('Output:') ||
          trimmed.startsWith('Result:') ||
          trimmed.startsWith('Error:')
        ) {
          toolSawClosedFence = false;
          toolBlankAfterClosedFence = false;
        } else if (toolBlankAfterClosedFence && !ZED_TOOL_CALL_HEADER_RE.test(trimmed) && !ZED_TOOL_STATUS_RE.test(trimmed) && trimmed !== '<thinking>') {
          flush();
          mode = 'text';
          toolSawClosedFence = false;
          toolBlankAfterClosedFence = false;
        }
      }
      if (trimmed === '<thinking>') {
        flush();
        mode = 'thinking';
        continue;
      }
      if (trimmed.startsWith('<thinking>') && trimmed.endsWith('</thinking>') && trimmed.length > '<thinking></thinking>'.length) {
        flush();
        const inlineThinking = trimmed.slice('<thinking>'.length, -'</thinking>'.length).trim();
        if (inlineThinking) {
          streamParts.push({ type: 'reasoning-delta', text: inlineThinking });
        }
        mode = 'text';
        continue;
      }
      const toolMatch = trimmed.match(ZED_TOOL_CALL_HEADER_RE);
      if (toolMatch?.[1]) {
        flush();
        mode = 'tool';
        const rawToolName = toolMatch[1].trim();
        activeToolName = rawToolName.startsWith('`') && rawToolName.endsWith('`') && rawToolName.length >= 2 ? rawToolName.slice(1, -1).trim() : rawToolName;
        activeToolStatus = 'Completed';
        expectingToolStatus = true;
        toolSawClosedFence = false;
        toolBlankAfterClosedFence = false;
        continue;
      }
      if (mode === 'tool' && expectingToolStatus) {
        if (trimmed === '') continue;
        const statusMatch = trimmed.match(ZED_TOOL_STATUS_RE);
        if (statusMatch?.[1]) {
          activeToolStatus = statusMatch[1].trim();
          expectingToolStatus = false;
          continue;
        }
        expectingToolStatus = false;
      }
    }

    buffer.push(line);
  }
  flush();

  const hasStructuredParts = streamParts.some((part) => part.type !== 'text-delta');
  const content = textSections.join('\n\n').trim();

  return {
    content,
    ...(hasStructuredParts ? { streamParts } : {}),
  };
}

export function parseZedThreadMarkdown(source: string): ParsedZedThread {
  const lines = source.replaceAll('\r\n', '\n').split('\n');
  let title: string | null = null;
  const leadingLines: string[] = [];
  const messages: ZedParsedMessage[] = [];
  const compactions: ZedParsedCompaction[] = [];

  type ActiveSection =
    | { kind: 'leading' }
    | { kind: 'message'; role: MessageRole; author?: string | null; station?: string | null; mergeableAssistant?: boolean; lines: string[] }
    | { kind: 'compaction'; status: string; lines: string[] };

  let section: ActiveSection = { kind: 'leading' };
  let fence: FenceState | null = null;
  let inThinking = false;
  let lastFlushedWasAssistantAfterTool = false;
  const toolCounter = { count: 0 };

  const flushSection = () => {
    if (section.kind === 'leading') return;
    if (section.kind === 'compaction') {
      lastFlushedWasAssistantAfterTool = false;
      const body = section.lines.join('\n').trim();
      let summary = body;
      let error: string | null = null;
      const errIdx = body.lastIndexOf('\n\n**Error:** ');
      if (errIdx >= 0) {
        summary = body.slice(0, errIdx).trim();
        error = body.slice(errIdx + '\n\n**Error:** '.length).trim();
      } else if (body.startsWith('**Error:** ')) {
        summary = '';
        error = body.slice('**Error:** '.length).trim();
      }
      if (summary || error) {
        compactions.push({
          status: section.status,
          summary: summary || error || 'Context compacted',
          error,
        });
      }
      return;
    }

    const rawBody = section.lines.join('\n').trim();
    if (section.role === MessageRole.ASSISTANT) {
      const parsed = parseAssistantBodyBlocks(rawBody, toolCounter);
      if (parsed.content || (parsed.streamParts && parsed.streamParts.length > 0)) {
        const previous = messages[messages.length - 1];
        const canMerge =
          Boolean(section.mergeableAssistant) &&
          lastFlushedWasAssistantAfterTool &&
          previous?.role === MessageRole.ASSISTANT &&
          (section.author == null || (previous.author ?? null) === section.author) &&
          (section.station == null || (previous.station ?? null) === section.station);

        if (canMerge && previous) {
          const prevParts = previous.streamParts ?? (previous.content ? [{ type: 'text-delta', text: previous.content }] : []);
          const nextParts = parsed.streamParts ?? (parsed.content ? [{ type: 'text-delta', text: parsed.content }] : []);
          previous.content = [previous.content, parsed.content].filter((value) => value.trim().length > 0).join('\n\n');
          previous.streamParts = [...prevParts, ...nextParts];
        } else {
          messages.push({
            role: MessageRole.ASSISTANT,
            content: parsed.content,
            streamParts: parsed.streamParts,
            author: section.author ?? null,
            ...(section.station ? { station: section.station } : {}),
          });
        }

        const latest = messages[messages.length - 1];
        const lastPartType = latest?.streamParts?.[latest.streamParts.length - 1]?.type;
        lastFlushedWasAssistantAfterTool =
          Boolean(section.mergeableAssistant) && (lastPartType === 'tool-call' || lastPartType === 'tool-result' || lastPartType === 'tool-error');
      }
      return;
    }

    lastFlushedWasAssistantAfterTool = false;
    if (rawBody) {
      messages.push({
        role: section.role,
        content: rawBody,
        author: section.author ?? null,
      });
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();

    if (inThinking) {
      if (section.kind === 'message') section.lines.push(line);
      if (trimmed === '</thinking>') inThinking = false;
      continue;
    }

    const nextFence = updateFenceState(line, fence);
    const wasInFence = fence !== null;
    fence = nextFence;

    if (!wasInFence && fence === null) {
      if (section.kind === 'leading' && !title && /^#\s+/.test(trimmed)) {
        title = trimmed.replace(/^#\s+/, '').trim() || null;
        continue;
      }

      const userMatch = trimmed.match(ZED_USER_HEADING_RE);
      if (userMatch) {
        flushSection();
        section = { kind: 'message', role: MessageRole.USER, author: userMatch[1]?.trim() || null, lines: [] };
        continue;
      }

      const assistantMatch = trimmed.match(ZED_ASSISTANT_HEADING_RE);
      if (assistantMatch) {
        flushSection();
        const rawAuthor = assistantMatch[1]?.trim().replace(/^`|`$/g, '') || null;
        const rawStation = assistantMatch[2]?.trim().replace(/^`|`$/g, '') || null;
        section = { kind: 'message', role: MessageRole.ASSISTANT, author: rawAuthor, station: rawStation, mergeableAssistant: true, lines: [] };
        continue;
      }

      if (ZED_SYSTEM_HEADING_RE.test(trimmed)) {
        flushSection();
        section = { kind: 'message', role: MessageRole.SYSTEM, lines: [] };
        continue;
      }

      if (ZED_TOOL_HEADING_RE.test(trimmed)) {
        flushSection();
        section = { kind: 'message', role: MessageRole.TOOL, lines: [] };
        continue;
      }

      if (ZED_SESSION_HEADING_RE.test(trimmed)) {
        flushSection();
        const label = trimmed.replace(/^##\s+/, '').trim();
        section = { kind: 'message', role: MessageRole.ASSISTANT, author: label, lines: [] };
        continue;
      }

      if (ZED_INPUT_REQUESTED_HEADING_RE.test(trimmed)) {
        flushSection();
        section = { kind: 'message', role: MessageRole.ASSISTANT, author: 'Input Requested', lines: [] };
        continue;
      }

      const compactionMatch = trimmed.match(ZED_COMPACTION_HEADING_RE);
      if (compactionMatch) {
        flushSection();
        section = { kind: 'compaction', status: compactionMatch[1]?.trim() || 'Completed', lines: [] };
        continue;
      }

      // Standalone Zed Tool Call entry occurring outside an Assistant section
      if (ZED_TOOL_CALL_HEADER_RE.test(trimmed) && (section.kind !== 'message' || section.role !== MessageRole.ASSISTANT)) {
        flushSection();
        section = { kind: 'message', role: MessageRole.ASSISTANT, mergeableAssistant: true, lines: [line] };
        continue;
      }

      if (trimmed === '<thinking>' && section.kind === 'message') {
        inThinking = true;
        section.lines.push(line);
        continue;
      }
    }

    if (section.kind === 'leading') {
      leadingLines.push(line);
    } else {
      section.lines.push(line);
    }
  }

  flushSection();

  return {
    title,
    leadingContext: leadingLines.join('\n').trim(),
    messages,
    compactions,
  };
}
