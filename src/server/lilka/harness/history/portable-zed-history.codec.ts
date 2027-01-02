import { createHash } from 'node:crypto';
import {
  formatCompactionAsZedMarkdown,
  formatMessageAsZedMarkdown,
  parseFrontmatterMarkdown,
  parseZedThreadMarkdown,
  serializeFrontmatterMarkdown,
  updateFenceState,
  type ZedMessageFormatInput,
  type ZedParsedCompaction,
  type ZedParsedMessage,
} from '@/server/shared/dotagents';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';

export interface PortableConversationFrontmatter {
  id: string;
  title: string;
  surface: string;
  archived: boolean;
  settled?: boolean;
  parentConversationId?: string | null;
  parentHistoryAccess?: boolean;
  isSubagent?: boolean;
  userControlled?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PortableConversationDocument {
  metadata: PortableConversationFrontmatter;
  messages: ZedMessageFormatInput[];
  compactions?: Array<{ summary: string; status?: 'Completed' | 'Failed' | 'Canceled' | 'In Progress'; error?: string | null }>;
}

export interface ParsedPortableConversationDocument {
  metadata: PortableConversationFrontmatter;
  messages: ZedParsedMessage[];
  compactions: ZedParsedCompaction[];
}

export interface PortableTaskFrontmatter {
  id: string;
  status: 'completed' | 'failed' | 'cancelled';
  startedAt: string;
  finishedAt: string;
  parentTaskId?: string | null;
}

export interface PortableTaskComment {
  authorType: 'agent' | 'user' | 'system';
  authorName?: string | null;
  authorRef?: string | null;
  stepRef?: string | null;
  body: string;
  createdAt: string;
}

export interface PortableTaskDocument {
  metadata: PortableTaskFrontmatter;
  title: string;
  request: string;
  output?: string | null;
  messages?: ZedMessageFormatInput[];
  comments?: PortableTaskComment[];
}

export interface ParsedPortableTaskDocument {
  metadata: PortableTaskFrontmatter;
  title: string;
  request: string;
  output: string | null;
  messages: ZedParsedMessage[];
  comments: PortableTaskComment[];
}

const TASK_TURN_HEADING_RE =
  /^(?:##\s+(?:User|Assistant|System|Tool)(?:\s*\([^)]+\))?(?:\s+—\s+.*)?|##\s+Context Compaction(?:\s+\([^)]+\))?|##\s+Input Requested|##\s+(?:Message\s+(?:from|to)\s+.+|Session message)|\*\*Tool Call:\s*.+?\*\*)\s*$/;

function stableUuid(seed: string): string {
  const hash = createHash('sha256').update(seed).digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

function formatTimeTag(isoTimestamp: string): string {
  const match = isoTimestamp.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  if (match?.[1] && match[2]) return `${match[1]} ${match[2]}`;
  return isoTimestamp;
}

function normalizeIsoTimestamp(value: unknown, fallback: string): string {
  if (typeof value !== 'string' || !value.trim()) return fallback;
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(trimmed)) {
    const candidate = `${trimmed.replace(' ', 'T')}:00.000Z`;
    if (!Number.isNaN(Date.parse(candidate))) return candidate;
  }
  const parsed = Date.parse(trimmed);
  return Number.isNaN(parsed) ? fallback : new Date(parsed).toISOString();
}

function deriveTitle(raw: string, fallback: string): string {
  const firstLine = raw
    .replaceAll('\r\n', '\n')
    .split('\n')
    .map((line) => line.trim())
    .find(Boolean);
  if (!firstLine) return fallback;
  return firstLine.length > 80 ? `${firstLine.slice(0, 77).trimEnd()}...` : firstLine;
}

/**
 * Serializes a conversation as a single Markdown file:
 * minimal YAML frontmatter + 100% pure Zed Thread Markdown body (zero JSON/HTML comments).
 */
export function serializePortableConversationMarkdown(doc: PortableConversationDocument): string {
  const frontmatter: Record<string, unknown> = {
    id: doc.metadata.id,
    title: doc.metadata.title,
    ...(doc.metadata.surface && doc.metadata.surface !== 'chat' ? { surface: doc.metadata.surface } : {}),
    ...(doc.metadata.archived ? { archived: true } : {}),
    ...(doc.metadata.settled ? { settled: true } : {}),
    ...(doc.metadata.parentConversationId ? { parent_conversation: doc.metadata.parentConversationId } : {}),
    ...(doc.metadata.isSubagent ? { subagent: true } : {}),
    ...(doc.metadata.userControlled ? { user_controlled: true } : {}),
    ...(doc.metadata.parentConversationId && doc.metadata.parentHistoryAccess === false ? { parent_history_access: false } : {}),
    created_at: doc.metadata.createdAt,
    updated_at: doc.metadata.updatedAt,
  };

  const sections: string[] = [`# ${doc.metadata.title}`];
  for (const message of doc.messages) {
    const rendered = formatMessageAsZedMarkdown(message).trimEnd();
    if (rendered) sections.push(rendered);
  }
  for (const compaction of doc.compactions ?? []) {
    const rendered = formatCompactionAsZedMarkdown(compaction).trimEnd();
    if (rendered) sections.push(rendered);
  }

  return serializeFrontmatterMarkdown(frontmatter, sections.join('\n\n'));
}

/**
 * Parses a pure Zed Markdown conversation file (with minimal YAML frontmatter,
 * or even a frontmatter-less Zed export) back into structured messages.
 */
export function parsePortableConversationMarkdown(
  source: string,
  options: { fallbackIdSeed?: string; fallbackTitle?: string; fallbackTimestamp?: string } = {},
): ParsedPortableConversationDocument {
  const { frontmatter, body } = parseFrontmatterMarkdown(source);
  const parsed = parseZedThreadMarkdown(body);
  const fallbackNow = options.fallbackTimestamp ?? new Date().toISOString();

  const title =
    (typeof frontmatter.title === 'string' && frontmatter.title.trim()) ||
    parsed.title ||
    options.fallbackTitle?.trim() ||
    (parsed.messages[0]?.content ? deriveTitle(parsed.messages[0].content, 'Conversation') : 'Conversation');

  const id = (typeof frontmatter.id === 'string' && frontmatter.id.trim()) || stableUuid(`conversation:${options.fallbackIdSeed ?? title}`);

  const createdAt = normalizeIsoTimestamp(frontmatter.created_at ?? frontmatter.createdAt, fallbackNow);
  const updatedAt = normalizeIsoTimestamp(frontmatter.updated_at ?? frontmatter.updatedAt, createdAt);
  const surface = (typeof frontmatter.surface === 'string' && frontmatter.surface.trim()) || 'chat';
  const archived = Boolean(frontmatter.archived);
  const settled = Boolean(frontmatter.settled);
  const parentRaw = frontmatter.parent_conversation ?? frontmatter.parentConversationRef;
  const parentConversationId = typeof parentRaw === 'string' && parentRaw.trim() ? parentRaw.trim() : null;
  const isSubagent = Boolean(frontmatter.subagent ?? frontmatter.is_subagent ?? frontmatter.isSubagent);
  const userControlled = Boolean(frontmatter.user_controlled ?? frontmatter.userControlled);
  const rawHistoryAccess = frontmatter.parent_history_access ?? frontmatter.parentHistoryAccess;
  const parentHistoryAccess = typeof rawHistoryAccess === 'boolean' ? rawHistoryAccess : !isSubagent;

  return {
    metadata: {
      id,
      title,
      surface,
      archived,
      settled,
      parentConversationId,
      parentHistoryAccess,
      isSubagent,
      userControlled,
      createdAt,
      updatedAt,
    },
    messages: parsed.messages,
    compactions: parsed.compactions,
  };
}

/**
 * Serializes an agency task as a single Markdown file:
 * minimal YAML frontmatter + 100% pure Zed Markdown body (zero JSON/HTML comments).
 */
export function serializePortableTaskMarkdown(doc: PortableTaskDocument): string {
  const frontmatter: Record<string, unknown> = {
    id: doc.metadata.id,
    status: doc.metadata.status,
    ...(doc.metadata.parentTaskId ? { parent_task: doc.metadata.parentTaskId } : {}),
    started_at: doc.metadata.startedAt,
    finished_at: doc.metadata.finishedAt,
  };

  const title = doc.title.trim() || deriveTitle(doc.request, 'Task');
  const sections: string[] = [`# ${title}`];
  if (doc.request.trim()) {
    sections.push(doc.request.trim());
  }

  for (const message of doc.messages ?? []) {
    const rendered = formatMessageAsZedMarkdown(message, { includeAgentInHeading: true }).trimEnd();
    if (rendered) sections.push(rendered);
  }

  if (doc.output?.trim()) {
    sections.push(`## Output\n\n${doc.output.trim()}`);
  }

  const comments = doc.comments ?? [];
  if (comments.length > 0) {
    const renderedComments = comments.map((comment) => {
      const label = comment.authorName?.trim() || comment.authorRef?.trim() || comment.authorType;
      const stepTag = comment.stepRef ? ` (step: \`${comment.stepRef}\`)` : '';
      const heading = `### ${label}${stepTag} — ${formatTimeTag(comment.createdAt)}`;
      const trimmed = comment.body.trimEnd();
      return trimmed ? `${heading}\n\n${trimmed}` : heading;
    });
    sections.push(`## Comments\n\n${renderedComments.join('\n\n')}`);
  }

  return serializeFrontmatterMarkdown(frontmatter, sections.join('\n\n'));
}

function parsePureTaskComments(sectionText: string, fallbackIso: string): PortableTaskComment[] {
  const lines = sectionText.replaceAll('\r\n', '\n').split('\n');
  const comments: PortableTaskComment[] = [];
  const baseMs = Number.isNaN(Date.parse(fallbackIso)) ? Date.now() : Date.parse(fallbackIso);

  let active: { authorName: string; stepRef: string | null; createdAt: string; lines: string[] } | null = null;
  let fence: { char: '`' | '~'; length: number } | null = null;

  const flush = () => {
    if (!active) return;
    const body = active.lines.join('\n').trim();
    const lower = active.authorName.toLowerCase();
    const authorType: 'agent' | 'user' | 'system' = lower === 'system' ? 'system' : lower === 'user' || lower === 'human' ? 'user' : 'agent';
    comments.push({
      authorType,
      authorName: active.authorName,
      stepRef: active.stepRef,
      body,
      createdAt: active.createdAt,
    });
    active = null;
  };

  for (const line of lines) {
    const trimmed = line.trim();
    const nextFence = updateFenceState(line, fence);
    const wasInFence = fence !== null;
    fence = nextFence;

    if (!wasInFence && fence === null) {
      const headingMatch = trimmed.match(/^###\s+(.+)$/);
      if (headingMatch?.[1]) {
        flush();
        let header = headingMatch[1].trim();
        let createdAt = new Date(baseMs + comments.length * 1000).toISOString();
        const timeSplitIdx = header.lastIndexOf(' — ');
        if (timeSplitIdx > 0) {
          const maybeTime = header.slice(timeSplitIdx + 3).trim();
          const normalized = normalizeIsoTimestamp(maybeTime, '');
          if (normalized) {
            createdAt = normalized;
            header = header.slice(0, timeSplitIdx).trim();
          }
        }
        let stepRef: string | null = null;
        const stepMatch = header.match(/\s*\(step:\s*`?([^`)]+)`?\)\s*$/i);
        if (stepMatch?.[1]) {
          stepRef = stepMatch[1].trim();
          header = header.slice(0, header.length - stepMatch[0].length).trim();
        }
        active = {
          authorName: header.replace(/^`|`$/g, '').trim() || 'User',
          stepRef,
          createdAt,
          lines: [],
        };
        continue;
      }
    }

    if (active) active.lines.push(line);
  }
  flush();

  return comments;
}

/**
 * Parses a pure Zed Markdown agency task file back into structured task data,
 * execution turns, output, and comments.
 */
export function parsePortableTaskMarkdown(
  source: string,
  options: { fallbackIdSeed?: string; fallbackTitle?: string; fallbackTimestamp?: string } = {},
): ParsedPortableTaskDocument {
  const { frontmatter, body } = parseFrontmatterMarkdown(source);
  const lines = body.replaceAll('\r\n', '\n').split('\n');

  const mainLines: string[] = [];
  const outputLines: string[] = [];
  const commentsLines: string[] = [];
  let bucket: 'main' | 'output' | 'comments' = 'main';
  let fence: { char: '`' | '~'; length: number } | null = null;
  let inThinking = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (inThinking) {
      if (bucket === 'main') mainLines.push(line);
      else if (bucket === 'output') outputLines.push(line);
      else commentsLines.push(line);
      if (trimmed === '</thinking>') inThinking = false;
      continue;
    }

    const nextFence = updateFenceState(line, fence);
    const wasInFence = fence !== null;
    fence = nextFence;

    if (!wasInFence && fence === null) {
      if (trimmed === '## Output' || trimmed === '# Output' || trimmed === '# Result') {
        bucket = 'output';
        continue;
      }
      if (trimmed === '## Comments' || trimmed === '# Comments') {
        bucket = 'comments';
        continue;
      }
      if (trimmed === '<thinking>') inThinking = true;
    }

    if (bucket === 'main') mainLines.push(line);
    else if (bucket === 'output') outputLines.push(line);
    else commentsLines.push(line);
  }

  let startIdx = 0;
  while (startIdx < mainLines.length && mainLines[startIdx]?.trim() === '') startIdx++;
  let headingTitle: string | null = null;
  if (startIdx < mainLines.length) {
    const first = mainLines[startIdx]?.trim() ?? '';
    if (/^#\s+/.test(first) && first !== '# Request') {
      headingTitle = first.replace(/^#\s+/, '').trim() || null;
      startIdx++;
    } else if (first === '# Request') {
      startIdx++;
    }
  }
  const afterTitle = mainLines.slice(startIdx);

  let turnSplitIdx = -1;
  let splitFence: { char: '`' | '~'; length: number } | null = null;
  for (let i = 0; i < afterTitle.length; i++) {
    const line = afterTitle[i] ?? '';
    const nextFence = updateFenceState(line, splitFence);
    const wasInFence = splitFence !== null;
    splitFence = nextFence;
    if (wasInFence || splitFence !== null) continue;
    if (TASK_TURN_HEADING_RE.test(line.trim())) {
      turnSplitIdx = i;
      break;
    }
  }

  const request = (turnSplitIdx === -1 ? afterTitle : afterTitle.slice(0, turnSplitIdx)).join('\n').trim();
  const turnsRaw = (turnSplitIdx === -1 ? [] : afterTitle.slice(turnSplitIdx)).join('\n').trim();
  const parsedTurns = turnsRaw ? parseZedThreadMarkdown(turnsRaw) : { messages: [] as ZedParsedMessage[] };
  const output = outputLines.join('\n').trim() || null;

  const fallbackNow = options.fallbackTimestamp ?? new Date().toISOString();
  const startedAt = normalizeIsoTimestamp(frontmatter.started_at ?? frontmatter.startedAt, fallbackNow);
  const finishedAt = normalizeIsoTimestamp(frontmatter.finished_at ?? frontmatter.finishedAt, startedAt);
  const rawStatus = frontmatter.status;
  const status: 'completed' | 'failed' | 'cancelled' =
    rawStatus === 'failed' || rawStatus === 'cancelled' || rawStatus === 'completed' ? rawStatus : 'completed';

  const title = headingTitle || options.fallbackTitle?.trim() || deriveTitle(request, 'Task');
  const id = (typeof frontmatter.id === 'string' && frontmatter.id.trim()) || stableUuid(`task:${options.fallbackIdSeed ?? title}`);
  const parentRaw = frontmatter.parent_task ?? frontmatter.parentTaskRef;
  const parentTaskId = typeof parentRaw === 'string' && parentRaw.trim() ? parentRaw.trim() : null;
  const comments = commentsLines.length ? parsePureTaskComments(commentsLines.join('\n'), finishedAt) : [];

  return {
    metadata: {
      id,
      status,
      startedAt,
      finishedAt,
      parentTaskId,
    },
    title,
    request: request || (parsedTurns.messages.find((m) => m.role === MessageRole.USER)?.content ?? ''),
    output,
    messages: parsedTurns.messages,
    comments,
  };
}
