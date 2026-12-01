import { z } from 'zod';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { omitDefaults, parseFrontmatterMarkdown, serializeFrontmatterMarkdown } from './dotagents-yaml.codec';
import { formatMessageBodyAsZedMarkdown, formatZedRoleHeading, parseZedThreadMarkdown, updateFenceState } from './dotagents-zed-thread.codec';

// biome-ignore-start lint/style/useNamingConvention: Portable DotAgents YAML/Markdown schemas use snake_case field names.

const MARKDOWN_SCHEMA_VERSION = 2 as const;
export const CHAT_MARKDOWN_SCHEMA_VERSION = 3 as const;
export const TASK_MARKDOWN_SCHEMA_VERSION = 3 as const;

const SESSION_CONTEXT_START = '<!-- dotagents:session-context -->';
const SESSION_CONTEXT_END = '<!-- /dotagents:session-context -->';
const MSG_MARKER_PREFIX = '<!-- dotagents:msg ';
const EVENT_MARKER_PREFIX = '<!-- dotagents:event ';
const COMMENT_MARKER_PREFIX = '<!-- dotagents:comment ';
const STEP_SECTION_PREFIX = '<!-- dotagents:step-section ';
const TASK_SECTION_OUTPUT_MARKER = '<!-- dotagents:section output -->';
const TASK_SECTION_FINAL_REPORT_MARKER = '<!-- dotagents:section final-report -->';
const TASK_SECTION_COMMENTS_MARKER = '<!-- dotagents:section comments -->';
const MARKER_SUFFIX = ' -->';

function encodeCommentJson(payload: unknown): string {
  return JSON.stringify(payload).replaceAll('-->', '--\\u003e');
}

function decodeCommentJson<T>(rawJson: string): T {
  return JSON.parse(rawJson.replaceAll('--\\u003e', '-->')) as T;
}

function formatTimeTag(isoTimestamp: string): string {
  const match = isoTimestamp.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  if (match?.[1] && match[2]) return `${match[1]} ${match[2]}`;
  return isoTimestamp;
}

// ---------------------------------------------------------------------------
// 1. Message & Compaction Event Schemas
// ---------------------------------------------------------------------------

export const DotAgentsMessageEventSchema = z.discriminatedUnion('op', [
  z
    .object({
      v: z.number().int().positive().default(1),
      op: z.literal('message'),
      seq: z.number().int().nonnegative(),
      id: z.string().min(1),
      role: z.enum(MessageRole),
      author: z.string().nullable().optional(),
      agent: z.string().nullable().optional(),
      model: z.string().nullable().optional(),
      step: z.string().nullable().optional(),
      lifecycle: z.enum(['accepted', 'generating', 'completed', 'failed', 'cancelled', 'legacy']).default('completed'),
      content: z.union([z.string(), z.array(z.record(z.string(), z.unknown()))]),
      stream_parts: z.array(z.record(z.string(), z.unknown())).nullable().optional(),
      usage: z.record(z.string(), z.unknown()).nullable().optional(),
      finish_reason: z.string().nullable().optional(),
      provider_metadata: z.record(z.string(), z.unknown()).nullable().optional(),
      provider_options: z.record(z.string(), z.unknown()).nullable().optional(),
      input: z.string().nullable().optional(),
      output: z.string().nullable().optional(),
      revision_of: z.string().nullable().optional(),
      created_at: z.string().min(1),
      completed_at: z.string().nullable().optional(),
      failed_at: z.string().nullable().optional(),
      cancelled_at: z.string().nullable().optional(),
    })
    .passthrough(),
  z
    .object({
      v: z.number().int().positive().default(1),
      op: z.literal('exclude_context'),
      target_id: z.string().min(1),
      reason: z.string().nullable().optional(),
      at: z.string().min(1),
    })
    .passthrough(),
  z
    .object({
      v: z.number().int().positive().default(1),
      op: z.literal('supersede'),
      target_id: z.string().min(1),
      replacement_id: z.string().nullable().optional(),
      reason: z.string().nullable().optional(),
      at: z.string().min(1),
    })
    .passthrough(),
  z
    .object({
      v: z.number().int().positive().default(1),
      op: z.literal('delete'),
      target_id: z.string().min(1),
      at: z.string().min(1),
    })
    .passthrough(),
]);

export type DotAgentsMessageEvent = z.infer<typeof DotAgentsMessageEventSchema>;

export const DotAgentsCompactionEventSchema = z
  .object({
    v: z.number().int().positive().default(1),
    id: z.string().min(1),
    active: z.boolean().default(true),
    covered_until_message_id: z.string().nullable().optional(),
    source_message_count: z.number().int().nonnegative().default(0),
    source_token_estimate: z.number().int().nonnegative().default(0),
    summary_token_estimate: z.number().int().nonnegative().default(0),
    created_at: z.string().min(1),
    summary: z.string().min(1),
  })
  .passthrough();

export type DotAgentsCompactionEvent = z.infer<typeof DotAgentsCompactionEventSchema>;

function isSingleTextPartArray(content: string | Array<Record<string, unknown>>): content is [{ type: 'text'; text: string }] {
  if (!Array.isArray(content) || content.length !== 1) return false;
  const first = content[0];
  if (!first || first.type !== 'text' || typeof first.text !== 'string') return false;
  return Object.keys(first).every((key) => key === 'type' || key === 'text');
}

/**
 * Serializes a chat or task message using Zed's thread Markdown structure (`## User`, `## Assistant`,
 * `<thinking>`, `**Tool Call: ...**\nStatus: ...`) paired with a compact invisible metadata
 * comment for lossless Lilka runtime fidelity (usage, tool inputs, lifecycle, step, agent, tombstones).
 */
function serializeChatMessageBlock(event: DotAgentsMessageEvent, options?: { includeAgentInHeading?: boolean }): string {
  if (event.op !== 'message') {
    return `${EVENT_MARKER_PREFIX}${encodeCommentJson(event)}${MARKER_SUFFIX}`;
  }
  const hasStreamParts = Array.isArray(event.stream_parts) && event.stream_parts.length > 0;
  const isPlainStringContent = typeof event.content === 'string';
  const isSingleTextPart = !isPlainStringContent && isSingleTextPartArray(event.content);

  const metaPayload: Record<string, unknown> = { ...event };
  if (isPlainStringContent && !hasStreamParts) {
    // Store plain string body directly in Markdown (human-editable, no duplication)
    delete metaPayload.content;
    metaPayload._body_string = true;
  } else if (isSingleTextPart && !hasStreamParts) {
    // Store single text-part user prompt directly in Markdown (human-editable, no duplication)
    delete metaPayload.content;
    metaPayload._body_text_part = true;
  }

  const agentLabel = options?.includeAgentInHeading ? (event.agent ?? event.author ?? null) : null;
  const heading = formatZedRoleHeading(event.role, agentLabel);
  const body = formatMessageBodyAsZedMarkdown({
    role: event.role,
    content: event.content,
    streamParts: event.stream_parts,
    lifecycle: event.lifecycle,
    author: event.author,
    agent: event.agent,
  });

  const parts = [`${MSG_MARKER_PREFIX}${encodeCommentJson(metaPayload)}${MARKER_SUFFIX}`, heading];
  if (body.trim().length > 0) {
    parts.push('', body.trimEnd());
  }
  return parts.join('\n');
}

function parseEmbeddedMessageEvents(sectionText: string): DotAgentsMessageEvent[] {
  const lines = sectionText.replaceAll('\r\n', '\n').split('\n');
  const events: DotAgentsMessageEvent[] = [];

  let activeMeta: (Record<string, unknown> & { _body_string?: boolean; _body_text_part?: boolean }) | null = null;
  let expectingHeading = false;
  let bodyLines: string[] = [];
  let fence: { char: '`' | '~'; length: number } | null = null;

  const flushActive = (trimTrailingRoleHeading = false) => {
    if (!activeMeta) return;
    const { _body_string, _body_text_part, ...rest } = activeMeta;
    if (trimTrailingRoleHeading && fence === null) {
      while (bodyLines.length > 0 && bodyLines[bodyLines.length - 1]?.trim() === '') {
        bodyLines.pop();
      }
      const lastLine = bodyLines[bodyLines.length - 1]?.trim() ?? '';
      if (/^## (User|Assistant|System|Tool)\b/.test(lastLine)) {
        bodyLines.pop();
      }
    }
    const bodyText = bodyLines.join('\n').trim();
    const contentPatch = _body_string
      ? { content: bodyText }
      : _body_text_part
        ? { content: [{ type: 'text', text: bodyText }] }
        : rest.op === 'message' && rest.content === undefined
          ? { content: bodyText }
          : {};
    const finalPayload: Record<string, unknown> = {
      ...rest,
      ...contentPatch,
    };
    events.push(DotAgentsMessageEventSchema.parse(finalPayload));
    activeMeta = null;
    expectingHeading = false;
    bodyLines = [];
    fence = null;
  };

  for (const line of lines) {
    const trimmed = line.trim();
    const nextFence = activeMeta && !expectingHeading ? updateFenceState(line, fence) : null;
    const insideFence = fence !== null || nextFence !== null;

    if (!insideFence) {
      if (trimmed.startsWith(MSG_MARKER_PREFIX) && trimmed.endsWith(MARKER_SUFFIX)) {
        flushActive(true);
        const rawJson = trimmed.slice(MSG_MARKER_PREFIX.length, -MARKER_SUFFIX.length);
        activeMeta = decodeCommentJson<Record<string, unknown> & { _body_string?: boolean; _body_text_part?: boolean }>(rawJson);
        expectingHeading = true;
        continue;
      }
      if (trimmed.startsWith(EVENT_MARKER_PREFIX) && trimmed.endsWith(MARKER_SUFFIX)) {
        flushActive();
        const rawJson = trimmed.slice(EVENT_MARKER_PREFIX.length, -MARKER_SUFFIX.length);
        events.push(DotAgentsMessageEventSchema.parse(decodeCommentJson(rawJson)));
        continue;
      }
      if (trimmed.startsWith(STEP_SECTION_PREFIX) && trimmed.endsWith(MARKER_SUFFIX)) {
        flushActive();
        continue;
      }
    }

    if (activeMeta && expectingHeading) {
      if (trimmed.startsWith('## ') || trimmed.startsWith('### ')) {
        expectingHeading = false;
        continue;
      }
      if (trimmed === '') continue;
      expectingHeading = false;
    }

    if (activeMeta) {
      fence = nextFence;
      // Stop if we hit a top-level step heading before the next marker (outside code fences)
      if (!insideFence && trimmed.startsWith('## Step: ')) {
        flushActive();
        continue;
      }
      bodyLines.push(line);
    }
  }
  flushActive();
  return events;
}

// ---------------------------------------------------------------------------
// 2. Single-File Chat Markdown (.agents/{agents|agencies}/{owner}/chats/{title}.md)
// ---------------------------------------------------------------------------

export const DotAgentsChatFrontmatterSchema = z
  .object({
    schema: z.number().int().positive().default(CHAT_MARKDOWN_SCHEMA_VERSION),
    title: z.string().min(1),
    kind: z.enum(ConversationKind).default(ConversationKind.AGENT),
    surface: z.enum(ConversationSurface).default(ConversationSurface.CHAT),
    pinned: z.boolean().default(false),
    archived: z.boolean().default(false),
    linked_task: z.string().nullable().optional(),
    parent_chat: z.string().nullable().optional(),
    parent_history_access: z.boolean().default(true),
    baseline_sha: z.string().nullable().optional(),
    acp_options: z.record(z.string(), z.unknown()).nullable().optional(),
    transitions: z.array(z.record(z.string(), z.unknown())).default([]),
    compactions: z.array(DotAgentsCompactionEventSchema).default([]),
    created_at: z.string().min(1),
    updated_at: z.string().min(1),
  })
  .passthrough();

export type DotAgentsChatFrontmatter = z.infer<typeof DotAgentsChatFrontmatterSchema>;

export interface DotAgentsChatDocument {
  frontmatter: DotAgentsChatFrontmatter;
  sessionContext: string;
  messages?: DotAgentsMessageEvent[];
  compactions?: DotAgentsCompactionEvent[];
}

export interface ParseChatMarkdownOptions {
  /** Fallback title used when importing a pure Zed Markdown file with no YAML frontmatter or `# Heading`. */
  fallbackTitle?: string;
  /** Fallback ISO timestamp used when importing a pure Zed Markdown file with no timestamps. */
  fallbackTimestamp?: string;
}

const CHAT_DEFAULTS: Record<string, unknown> = {
  kind: ConversationKind.AGENT,
  surface: ConversationSurface.CHAT,
  pinned: false,
  archived: false,
  linked_task: null,
  parent_chat: null,
  parent_history_access: true,
  baseline_sha: null,
  acp_options: null,
  transitions: [],
  compactions: [],
};

const CHAT_MANAGED_KEYS = [
  'schema',
  'title',
  'kind',
  'surface',
  'pinned',
  'archived',
  'linked_task',
  'parent_chat',
  'parent_history_access',
  'baseline_sha',
  'acp_options',
  'transitions',
  'compactions',
  'created_at',
  'updated_at',
] as const;

function deriveFallbackTitleFromMessages(messages: DotAgentsMessageEvent[]): string | null {
  for (const event of messages) {
    if (event.op !== 'message') continue;
    const raw =
      typeof event.content === 'string'
        ? event.content
        : event.content.map((part) => (part.type === 'text' && typeof part.text === 'string' ? part.text : '')).join(' ');
    const firstLine = raw
      .replaceAll('\r\n', '\n')
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line.length > 0);
    if (firstLine) {
      return firstLine.length > 80 ? `${firstLine.slice(0, 77).trimEnd()}...` : firstLine;
    }
  }
  return null;
}

export function parseChatMarkdown(source: string, options?: ParseChatMarkdownOptions): DotAgentsChatDocument {
  const { frontmatter, rawFrontmatter, body } = parseFrontmatterMarkdown(source);

  let workingBody = body.replaceAll('\r\n', '\n');
  let sessionContext = '';

  const ctxStart = workingBody.indexOf(SESSION_CONTEXT_START);
  const ctxEnd = workingBody.indexOf(SESSION_CONTEXT_END);
  if (ctxStart >= 0 && ctxEnd > ctxStart) {
    sessionContext = workingBody.slice(ctxStart + SESSION_CONTEXT_START.length, ctxEnd).trim();
    workingBody = `${workingBody.slice(0, ctxStart)}\n${workingBody.slice(ctxEnd + SESSION_CONTEXT_END.length)}`;
  }

  let messages = parseEmbeddedMessageEvents(workingBody);
  let zedTitle: string | null = null;
  let zedCompactions: DotAgentsCompactionEvent[] = [];
  let zedLeadingContext = '';

  // Pure Zed Markdown fallback (no `<!-- dotagents:msg ... -->` markers present)
  if (messages.length === 0) {
    const zed = parseZedThreadMarkdown(workingBody);
    zedTitle = zed.title;
    zedLeadingContext = zed.leadingContext;
    if (zed.messages.length > 0 || zed.compactions.length > 0) {
      const baseIso = (typeof frontmatter.created_at === 'string' && frontmatter.created_at.trim()) || options?.fallbackTimestamp || new Date().toISOString();
      const baseMs = Date.parse(baseIso);
      const validBaseMs = Number.isNaN(baseMs) ? Date.now() : baseMs;

      messages = zed.messages.map((msg, idx) => {
        const ts = new Date(validBaseMs + idx).toISOString();
        const seq = idx + 1;
        return DotAgentsMessageEventSchema.parse({
          v: 1,
          op: 'message',
          seq,
          id: `msg_${String(seq).padStart(4, '0')}`,
          role: msg.role,
          author: msg.author ?? null,
          lifecycle: 'completed',
          content: msg.role === MessageRole.USER ? [{ type: 'text', text: msg.content }] : msg.content,
          ...(msg.streamParts && msg.streamParts.length > 0 ? { stream_parts: msg.streamParts } : {}),
          created_at: ts,
          completed_at: ts,
        });
      });

      zedCompactions = zed.compactions.map((comp, idx) => {
        const seq = idx + 1;
        return DotAgentsCompactionEventSchema.parse({
          v: 1,
          id: `cmp_${String(seq).padStart(4, '0')}`,
          active: idx === zed.compactions.length - 1,
          created_at: new Date(validBaseMs + messages.length + idx).toISOString(),
          summary: comp.summary,
        });
      });
    }
  }

  const hasValidZedContent = messages.length > 0 || zedCompactions.length > 0;
  const fallbackNow = options?.fallbackTimestamp ?? new Date().toISOString();
  const frontmatterCandidate: Record<string, unknown> =
    rawFrontmatter === null && hasValidZedContent
      ? {
          schema: CHAT_MARKDOWN_SCHEMA_VERSION,
          title: zedTitle || options?.fallbackTitle?.trim() || deriveFallbackTitleFromMessages(messages) || 'Chat Importado',
          created_at: fallbackNow,
          updated_at: fallbackNow,
          ...frontmatter,
        }
      : {
          ...frontmatter,
          ...(hasValidZedContent && !frontmatter.title
            ? { title: zedTitle || options?.fallbackTitle?.trim() || deriveFallbackTitleFromMessages(messages) || 'Chat Importado' }
            : {}),
          ...(hasValidZedContent && !frontmatter.created_at ? { created_at: fallbackNow } : {}),
          ...(hasValidZedContent && !frontmatter.updated_at
            ? { updated_at: (typeof frontmatter.created_at === 'string' && frontmatter.created_at) || fallbackNow }
            : {}),
        };

  const parsed = DotAgentsChatFrontmatterSchema.parse(frontmatterCandidate);

  // Merge frontmatter compactions with any Zed `## Context Compaction (...)` sections
  const mergedCompactions = [...(parsed.compactions ?? [])];
  for (const comp of zedCompactions) {
    if (!mergedCompactions.some((existing) => existing.summary.trim() === comp.summary.trim())) {
      mergedCompactions.push(comp);
    }
  }

  if (!sessionContext) {
    if (messages.length > 0) {
      sessionContext = zedLeadingContext;
    } else {
      const trimmed = workingBody.trim();
      const withoutTitle = trimmed.startsWith(`# ${parsed.title}`) ? trimmed.slice(`# ${parsed.title}`.length).trim() : trimmed;
      sessionContext = withoutTitle;
    }
  }

  return {
    frontmatter: parsed,
    sessionContext,
    messages,
    compactions: mergedCompactions,
  };
}

export function serializeChatMarkdown(doc: DotAgentsChatDocument, existingSource?: string | null): string {
  const compactions = doc.compactions ?? doc.frontmatter.compactions ?? [];
  const compact = omitDefaults(
    {
      ...doc.frontmatter,
      compactions,
      schema: CHAT_MARKDOWN_SCHEMA_VERSION,
    },
    CHAT_DEFAULTS,
  );
  compact.schema = CHAT_MARKDOWN_SCHEMA_VERSION;
  compact.title = doc.frontmatter.title;
  compact.created_at = doc.frontmatter.created_at;
  compact.updated_at = doc.frontmatter.updated_at;

  const bodyParts: string[] = [`# ${doc.frontmatter.title}`];
  if (doc.sessionContext.trim().length > 0) {
    bodyParts.push(`${SESSION_CONTEXT_START}\n${doc.sessionContext.trim()}\n${SESSION_CONTEXT_END}`);
  }
  const messages = doc.messages ?? [];
  for (const event of messages) {
    bodyParts.push(serializeChatMessageBlock(event));
  }

  return serializeFrontmatterMarkdown(compact, bodyParts.join('\n\n'), {
    existingSource,
    managedKeys: CHAT_MANAGED_KEYS,
  });
}

// ---------------------------------------------------------------------------
// 3. Task Comments Schema & Inline Helpers
// ---------------------------------------------------------------------------

export const DotAgentsTaskCommentEventSchema = z
  .object({
    v: z.number().int().positive().default(1),
    id: z.string().min(1),
    step: z.string().nullable().optional(),
    attempt: z.number().int().nullable().optional(),
    author_type: z.enum(['agent', 'user', 'system']),
    author_id: z.string().nullable().optional(),
    author_name: z.string().nullable().optional(),
    body: z.string(),
    evidence: z.array(z.record(z.string(), z.unknown())).nullable().optional(),
    execution_scope: z.record(z.string(), z.unknown()).nullable().optional(),
    created_at: z.string().min(1),
  })
  .passthrough();

export type DotAgentsTaskCommentEvent = z.infer<typeof DotAgentsTaskCommentEventSchema>;

export const DotAgentsTaskCommentsFrontmatterSchema = z
  .object({
    schema: z.number().int().positive().default(MARKDOWN_SCHEMA_VERSION),
    task: z.string().min(1),
    agency: z.string().nullable().optional(),
  })
  .passthrough();

export interface DotAgentsTaskCommentsDocument {
  frontmatter: z.infer<typeof DotAgentsTaskCommentsFrontmatterSchema>;
  comments: DotAgentsTaskCommentEvent[];
}

function serializeTaskCommentBlock(comment: DotAgentsTaskCommentEvent, headingLevel: '##' | '###'): string {
  const validated = DotAgentsTaskCommentEventSchema.parse(comment);
  const { body, ...meta } = validated;
  const authorLabel = validated.author_name || validated.author_id || validated.author_type;
  const stepTag = validated.step ? ` (step: \`${validated.step}\`)` : '';
  const heading = `${headingLevel} ${authorLabel}${stepTag} — ${formatTimeTag(validated.created_at)}`;
  const trimmedBody = body.trimEnd();
  return trimmedBody
    ? `${COMMENT_MARKER_PREFIX}${encodeCommentJson(meta)}${MARKER_SUFFIX}\n${heading}\n\n${trimmedBody}`
    : `${COMMENT_MARKER_PREFIX}${encodeCommentJson(meta)}${MARKER_SUFFIX}\n${heading}`;
}

function normalizeCommentTimestamp(raw: string | undefined, fallbackIso: string): string {
  const trimmed = raw?.trim();
  if (!trimmed) return fallbackIso;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(trimmed)) {
    const isoCandidate = `${trimmed.replace(' ', 'T')}:00.000Z`;
    if (!Number.isNaN(Date.parse(isoCandidate))) return isoCandidate;
  }
  if (!Number.isNaN(Date.parse(trimmed))) return new Date(trimmed).toISOString();
  return fallbackIso;
}

function parseTaskCommentBlocks(sectionText: string, fallbackTimestamp?: string): DotAgentsTaskCommentEvent[] {
  const lines = sectionText.replaceAll('\r\n', '\n').split('\n');
  const comments: DotAgentsTaskCommentEvent[] = [];
  let activeMeta: Record<string, unknown> | null = null;
  let expectingHeading = false;
  let bodyLines: string[] = [];
  let fence: { char: '`' | '~'; length: number } | null = null;

  const flushEmbedded = () => {
    if (!activeMeta) return;
    comments.push(
      DotAgentsTaskCommentEventSchema.parse({
        ...activeMeta,
        body: bodyLines.join('\n').trim(),
      }),
    );
    activeMeta = null;
    expectingHeading = false;
    bodyLines = [];
    fence = null;
  };

  for (const line of lines) {
    const trimmed = line.trim();
    const nextFence = activeMeta && !expectingHeading ? updateFenceState(line, fence) : null;
    const insideFence = fence !== null || nextFence !== null;

    if (!insideFence && trimmed.startsWith(COMMENT_MARKER_PREFIX) && trimmed.endsWith(MARKER_SUFFIX)) {
      flushEmbedded();
      const rawJson = trimmed.slice(COMMENT_MARKER_PREFIX.length, -MARKER_SUFFIX.length);
      activeMeta = decodeCommentJson<Record<string, unknown>>(rawJson);
      expectingHeading = true;
      continue;
    }
    if (activeMeta && expectingHeading) {
      if (trimmed.startsWith('### ') || trimmed.startsWith('## ')) {
        expectingHeading = false;
        continue;
      }
      if (trimmed === '') continue;
      expectingHeading = false;
    }
    if (activeMeta) {
      fence = nextFence;
      bodyLines.push(line);
    }
  }
  flushEmbedded();

  if (comments.length > 0) return comments;

  // Pure Markdown fallback (human-edited or exported `## Comments` without HTML metadata comments)
  const fallbackIso = fallbackTimestamp ?? new Date().toISOString();
  const baseMs = Number.isNaN(Date.parse(fallbackIso)) ? Date.now() : Date.parse(fallbackIso);
  let activePlain: { authorName: string; step: string | null; createdAt: string; lines: string[] } | null = null;
  let plainFence: { char: '`' | '~'; length: number } | null = null;
  const looseLines: string[] = [];

  const flushPlain = () => {
    if (!activePlain) return;
    const body = activePlain.lines.join('\n').trim();
    if (body) {
      const seq = comments.length + 1;
      const lower = activePlain.authorName.toLowerCase();
      const authorType = lower === 'system' ? 'system' : lower === 'human' || lower === 'user' ? 'user' : 'agent';
      comments.push(
        DotAgentsTaskCommentEventSchema.parse({
          v: 1,
          id: `cmt_${String(seq).padStart(4, '0')}`,
          step: activePlain.step,
          author_type: authorType,
          author_name: activePlain.authorName,
          body,
          created_at: activePlain.createdAt,
        }),
      );
    }
    activePlain = null;
  };

  for (const line of lines) {
    const trimmed = line.trim();
    const nextFence = updateFenceState(line, plainFence);
    const wasInFence = plainFence !== null;
    plainFence = nextFence;

    if (!wasInFence && plainFence === null) {
      const headingMatch = trimmed.match(/^###\s+(.+)$/);
      if (headingMatch?.[1]) {
        flushPlain();
        let rawHeader = headingMatch[1].trim();
        let createdAt = new Date(baseMs + comments.length).toISOString();
        const timeSplitIdx = rawHeader.lastIndexOf(' — ');
        if (timeSplitIdx > 0) {
          const maybeTime = rawHeader.slice(timeSplitIdx + 3).trim();
          const normalized = normalizeCommentTimestamp(maybeTime, '');
          if (normalized) {
            createdAt = normalized;
            rawHeader = rawHeader.slice(0, timeSplitIdx).trim();
          }
        }
        let step: string | null = null;
        const stepMatch = rawHeader.match(/\s*\(step:\s*`?([^`)]+)`?\)\s*$/i);
        if (stepMatch?.[1]) {
          step = stepMatch[1].trim();
          rawHeader = rawHeader.slice(0, rawHeader.length - stepMatch[0].length).trim();
        }
        activePlain = {
          authorName: rawHeader.replace(/^`|`$/g, '').trim() || 'Human',
          step,
          createdAt,
          lines: [],
        };
        continue;
      }
    }

    if (activePlain) {
      activePlain.lines.push(line);
    } else if (trimmed.length > 0 || looseLines.length > 0) {
      looseLines.push(line);
    }
  }
  flushPlain();

  if (comments.length === 0) {
    const looseBody = looseLines.join('\n').trim();
    if (looseBody) {
      comments.push(
        DotAgentsTaskCommentEventSchema.parse({
          v: 1,
          id: 'cmt_0001',
          author_type: 'user',
          author_name: 'Human',
          body: looseBody,
          created_at: new Date(baseMs).toISOString(),
        }),
      );
    }
  }

  return comments;
}

/**
 * Legacy standalone task comments file parser (`tasks/comments/{title}.md`),
 * retained for backward-compatible reading of pre-v3 DotAgents repositories.
 */
export function parseTaskCommentsMarkdown(source: string): DotAgentsTaskCommentsDocument {
  const { frontmatter, body } = parseFrontmatterMarkdown(source);
  const parsed = DotAgentsTaskCommentsFrontmatterSchema.parse({
    schema: MARKDOWN_SCHEMA_VERSION,
    task: 'task',
    ...frontmatter,
  });
  return { frontmatter: parsed, comments: parseTaskCommentBlocks(body) };
}

export function serializeTaskCommentsMarkdown(doc: DotAgentsTaskCommentsDocument, existingSource?: string | null): string {
  const fm: Record<string, unknown> = {
    schema: doc.frontmatter.schema ?? MARKDOWN_SCHEMA_VERSION,
    task: doc.frontmatter.task,
    ...(doc.frontmatter.agency ? { agency: doc.frontmatter.agency } : {}),
  };
  const blocks: string[] = [`# Comments: ${doc.frontmatter.task}`];
  for (const comment of doc.comments) {
    blocks.push(serializeTaskCommentBlock(comment, '##'));
  }
  return serializeFrontmatterMarkdown(fm, blocks.join('\n\n'), { existingSource });
}

// ---------------------------------------------------------------------------
// 4. Single-File Task Markdown (Zed-Style Chronological Flow + Inline Comments)
//    (.agents/agencies/{agency}/tasks/{title}.md & .agents/tasks/{title}.md)
// ---------------------------------------------------------------------------

export const DotAgentsTaskFrontmatterSchema = z
  .object({
    schema: z.number().int().positive().default(TASK_MARKDOWN_SCHEMA_VERSION),
    title: z.string().min(1),
    type: z.enum(TaskType).default(TaskType.AGENCY),
    status: z.enum(TaskStatus).default(TaskStatus.PENDING),
    protocol_version: z.number().int().positive().nullable().optional(),
    command: z.string().nullable().optional(),
    agent: z.string().nullable().optional(),
    pr_agent: z.string().nullable().optional(),
    start_step: z.string().nullable().optional(),
    target_step: z.string().nullable().optional(),
    current_step: z.string().nullable().optional(),
    completed_steps: z.array(z.string()).default([]),
    depends_on: z.string().nullable().optional(),
    spawned_by: z.string().nullable().optional(),
    origin: z
      .object({
        chat: z.string().nullable().optional(),
        agent: z.string().nullable().optional(),
        relative_path: z.string().nullable().optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
    trigger: z.record(z.string(), z.unknown()).nullable().optional(),
    workspace: z
      .object({
        use_worktree: z.boolean().default(false),
        strategy: z.string().nullable().optional(),
        base_branch: z.string().nullable().optional(),
        branch: z.string().nullable().optional(),
        base_sha: z.string().nullable().optional(),
        head_sha: z.string().nullable().optional(),
        revision_id: z.string().nullable().optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
    metrics: z
      .object({
        tokens_in: z.number().int().nullable().optional(),
        tokens_out: z.number().int().nullable().optional(),
        cost_usd: z.number().nullable().optional(),
        cost_status: z.enum(['local', 'calculated', 'unavailable']).nullable().optional(),
        duration_ms: z.number().int().nullable().optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
    step_executions: z.array(z.record(z.string(), z.unknown())).default([]),
    terminal_outcome: z.record(z.string(), z.unknown()).nullable().optional(),
    attachments: z.array(z.object({ path: z.string().min(1), mime_type: z.string().optional() }).passthrough()).default([]),
    compactions: z.array(DotAgentsCompactionEventSchema).default([]),
    archived_at: z.string().nullable().optional(),
    created_at: z.string().min(1),
    updated_at: z.string().min(1),
  })
  .passthrough();

export type DotAgentsTaskFrontmatter = z.infer<typeof DotAgentsTaskFrontmatterSchema>;

export interface DotAgentsTaskDocument {
  frontmatter: DotAgentsTaskFrontmatter;
  input: string;
  output?: string | null;
  finalReport?: string | null;
  messages?: DotAgentsMessageEvent[];
  compactions?: DotAgentsCompactionEvent[];
  comments?: DotAgentsTaskCommentEvent[];
}

export interface ParseTaskMarkdownOptions {
  /** Fallback title when importing a pure Markdown / Zed thread file with no YAML frontmatter or `# Title`. */
  fallbackTitle?: string;
  /** Fallback ISO timestamp when importing a Markdown file with no timestamps. */
  fallbackTimestamp?: string;
  /** Default task type when synthesized from a frontmatter-less Markdown file. */
  defaultType?: TaskType;
}

const TASK_DEFAULTS: Record<string, unknown> = {
  type: TaskType.AGENCY,
  status: TaskStatus.PENDING,
  protocol_version: null,
  command: null,
  agent: null,
  pr_agent: null,
  start_step: null,
  target_step: null,
  current_step: null,
  completed_steps: [],
  depends_on: null,
  spawned_by: null,
  origin: null,
  trigger: null,
  workspace: { use_worktree: false, strategy: null, base_branch: null, branch: null, base_sha: null, head_sha: null, revision_id: null },
  metrics: { tokens_in: null, tokens_out: null, cost_usd: null, cost_status: null, duration_ms: null },
  step_executions: [],
  terminal_outcome: null,
  attachments: [],
  compactions: [],
  archived_at: null,
};

const TASK_ZED_TURN_HEADING_RE =
  /^(?:##\s+(?:User|Assistant|System|Tool)(?:\s*\([^)]+\))?(?:\s+—\s+.*)?|##\s+Context Compaction(?:\s+\([^)]+\))?|##\s+Input Requested|##\s+(?:Message\s+(?:from|to)\s+.+|Session message)|\*\*Tool Call:\s*.+?\*\*)\s*$/;

interface SplitTaskBodyResult {
  headingTitle: string | null;
  input: string;
  messagesSection: string;
  output: string | null;
  finalReport: string | null;
  commentsSection: string | null;
}

function splitTaskBodySections(body: string): SplitTaskBodyResult {
  const normalized = body.replaceAll('\r\n', '\n');
  const lines = normalized.split('\n');

  // Detect whether this document uses explicit v3 section boundary markers or legacy v2 H1 layout
  let hasV3SectionMarkers = false;
  let hasLegacyH1Sections = false;
  let scanFence: { char: '`' | '~'; length: number } | null = null;
  for (const line of lines) {
    const nextFence = updateFenceState(line, scanFence);
    const wasInFence = scanFence !== null;
    scanFence = nextFence;
    if (wasInFence || scanFence !== null) continue;
    const trimmed = line.trim();
    if (trimmed === TASK_SECTION_OUTPUT_MARKER || trimmed === TASK_SECTION_FINAL_REPORT_MARKER || trimmed === TASK_SECTION_COMMENTS_MARKER) {
      hasV3SectionMarkers = true;
    }
    if (trimmed === '# Input' || trimmed === '# Steps') {
      hasLegacyH1Sections = true;
    }
  }

  // Case A: Legacy v2 format (`# Input`, `# Steps`, `# Output`, `# Final Report`)
  if (hasLegacyH1Sections && !hasV3SectionMarkers) {
    const sections: Record<string, string[]> = { input: [] };
    let current: 'input' | 'messagesSection' | 'output' | 'finalReport' | 'commentsSection' = 'input';
    let fence: { char: '`' | '~'; length: number } | null = null;

    for (const line of lines) {
      const nextFence = updateFenceState(line, fence);
      const wasInFence = fence !== null;
      fence = nextFence;
      if (!wasInFence && fence === null) {
        const trimmed = line.trim();
        if (trimmed === '# Input') {
          current = 'input';
          sections[current] = sections[current] ?? [];
          continue;
        }
        if (trimmed === '# Steps') {
          current = 'messagesSection';
          sections[current] = sections[current] ?? [];
          continue;
        }
        if (trimmed === '# Output') {
          current = 'output';
          sections[current] = sections[current] ?? [];
          continue;
        }
        if (trimmed === '# Final Report') {
          current = 'finalReport';
          sections[current] = sections[current] ?? [];
          continue;
        }
        if (trimmed === '# Comments' || trimmed === '## Comments') {
          current = 'commentsSection';
          sections[current] = sections[current] ?? [];
          continue;
        }
      }
      sections[current]?.push(line);
    }

    return {
      headingTitle: null,
      input: (sections.input ?? []).join('\n').trim(),
      messagesSection: (sections.messagesSection ?? []).join('\n').trim(),
      output: sections.output ? sections.output.join('\n').trim() || null : null,
      finalReport: sections.finalReport ? sections.finalReport.join('\n').trim() || null : null,
      commentsSection: sections.commentsSection ? sections.commentsSection.join('\n').trim() || null : null,
    };
  }

  // Case B: v3 format (with explicit section markers) or pure Zed/Markdown task
  const mainLines: string[] = [];
  const outputLines: string[] = [];
  const finalReportLines: string[] = [];
  const commentsLines: string[] = [];
  let activeBucket: 'main' | 'output' | 'finalReport' | 'comments' = 'main';
  let expectingSectionHeading = false;
  let fence: { char: '`' | '~'; length: number } | null = null;
  let inThinking = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (inThinking) {
      if (activeBucket === 'main') mainLines.push(line);
      else if (activeBucket === 'output') outputLines.push(line);
      else if (activeBucket === 'finalReport') finalReportLines.push(line);
      else commentsLines.push(line);
      if (trimmed === '</thinking>') inThinking = false;
      continue;
    }

    const nextFence = updateFenceState(line, fence);
    const wasInFence = fence !== null;
    fence = nextFence;

    if (!wasInFence && fence === null) {
      if (trimmed === TASK_SECTION_OUTPUT_MARKER) {
        activeBucket = 'output';
        expectingSectionHeading = true;
        continue;
      }
      if (trimmed === TASK_SECTION_FINAL_REPORT_MARKER) {
        activeBucket = 'finalReport';
        expectingSectionHeading = true;
        continue;
      }
      if (trimmed === TASK_SECTION_COMMENTS_MARKER) {
        activeBucket = 'comments';
        expectingSectionHeading = true;
        continue;
      }
      if (expectingSectionHeading) {
        if (trimmed === '## Output' || trimmed === '## Final Report' || trimmed === '## Comments') {
          expectingSectionHeading = false;
          continue;
        }
        if (trimmed === '') continue;
        expectingSectionHeading = false;
      }
      if (!hasV3SectionMarkers) {
        if (trimmed === '## Output' || trimmed === '# Output') {
          activeBucket = 'output';
          continue;
        }
        if (trimmed === '## Final Report' || trimmed === '# Final Report') {
          activeBucket = 'finalReport';
          continue;
        }
        if (trimmed === '## Comments' || trimmed === '# Comments') {
          activeBucket = 'comments';
          continue;
        }
      }
      if (trimmed === '<thinking>') {
        inThinking = true;
      }
    }

    if (activeBucket === 'main') mainLines.push(line);
    else if (activeBucket === 'output') outputLines.push(line);
    else if (activeBucket === 'finalReport') finalReportLines.push(line);
    else commentsLines.push(line);
  }

  // Extract optional leading `# Title` from mainLines
  let startIdx = 0;
  while (startIdx < mainLines.length && mainLines[startIdx]?.trim() === '') {
    startIdx++;
  }
  let headingTitle: string | null = null;
  if (startIdx < mainLines.length) {
    const firstNonEmpty = mainLines[startIdx]?.trim() ?? '';
    if (/^#\s+/.test(firstNonEmpty)) {
      headingTitle = firstNonEmpty.replace(/^#\s+/, '').trim() || null;
      startIdx++;
    }
  }
  const bodyAfterTitle = mainLines.slice(startIdx);

  // Split `input` (leading task prompt) vs `messagesSection` (interactions)
  let embeddedSplitIdx = -1;
  let zedSplitIdx = -1;
  let splitFence: { char: '`' | '~'; length: number } | null = null;
  for (let i = 0; i < bodyAfterTitle.length; i++) {
    const line = bodyAfterTitle[i] ?? '';
    const nextFence = updateFenceState(line, splitFence);
    const wasInFence = splitFence !== null;
    splitFence = nextFence;
    if (wasInFence || splitFence !== null) continue;
    const trimmed = line.trim();
    if (
      embeddedSplitIdx === -1 &&
      ((trimmed.startsWith(MSG_MARKER_PREFIX) && trimmed.endsWith(MARKER_SUFFIX)) ||
        (trimmed.startsWith(EVENT_MARKER_PREFIX) && trimmed.endsWith(MARKER_SUFFIX)))
    ) {
      embeddedSplitIdx = i;
      break;
    }
    if (zedSplitIdx === -1 && TASK_ZED_TURN_HEADING_RE.test(trimmed)) {
      zedSplitIdx = i;
    }
  }

  const splitIdx = embeddedSplitIdx !== -1 ? embeddedSplitIdx : zedSplitIdx;
  const input = (splitIdx === -1 ? bodyAfterTitle : bodyAfterTitle.slice(0, splitIdx)).join('\n').trim();
  const messagesSection = (splitIdx === -1 ? [] : bodyAfterTitle.slice(splitIdx)).join('\n').trim();

  return {
    headingTitle,
    input,
    messagesSection,
    output: outputLines.join('\n').trim() || null,
    finalReport: finalReportLines.join('\n').trim() || null,
    commentsSection: commentsLines.join('\n').trim() || null,
  };
}

export function parseTaskMarkdown(source: string, options?: ParseTaskMarkdownOptions): DotAgentsTaskDocument {
  const { frontmatter, rawFrontmatter, body } = parseFrontmatterMarkdown(source);
  const sections = splitTaskBodySections(body);

  const fallbackNow = (typeof frontmatter.created_at === 'string' && frontmatter.created_at.trim()) || options?.fallbackTimestamp || new Date().toISOString();
  const baseMs = Number.isNaN(Date.parse(fallbackNow)) ? Date.now() : Date.parse(fallbackNow);

  let messages = sections.messagesSection ? parseEmbeddedMessageEvents(sections.messagesSection) : [];
  let zedCompactions: DotAgentsCompactionEvent[] = [];

  if (messages.length === 0 && sections.messagesSection) {
    const zed = parseZedThreadMarkdown(sections.messagesSection);
    if (zed.messages.length > 0 || zed.compactions.length > 0) {
      messages = zed.messages.map((msg, idx) => {
        const seq = idx + 1;
        const ts = new Date(baseMs + idx).toISOString();
        return DotAgentsMessageEventSchema.parse({
          v: 1,
          op: 'message',
          seq,
          id: `msg_${String(seq).padStart(4, '0')}`,
          role: msg.role,
          author: msg.author ?? null,
          agent: msg.role === MessageRole.ASSISTANT ? (msg.author ?? null) : null,
          lifecycle: 'completed',
          content: msg.role === MessageRole.USER ? [{ type: 'text', text: msg.content }] : msg.content,
          ...(msg.streamParts && msg.streamParts.length > 0 ? { stream_parts: msg.streamParts } : {}),
          created_at: ts,
          completed_at: ts,
        });
      });
      zedCompactions = zed.compactions.map((comp, idx) => {
        const seq = idx + 1;
        return DotAgentsCompactionEventSchema.parse({
          v: 1,
          id: `cmp_${String(seq).padStart(4, '0')}`,
          active: idx === zed.compactions.length - 1,
          created_at: new Date(baseMs + messages.length + idx).toISOString(),
          summary: comp.summary,
        });
      });
    }
  }

  const comments = sections.commentsSection ? parseTaskCommentBlocks(sections.commentsSection, fallbackNow) : [];

  // Derive task input from leading section, falling back to first User turn for pure Zed imports
  let resolvedInput = sections.input;
  if (!resolvedInput && rawFrontmatter === null && messages.length > 0) {
    const firstUser = messages.find(
      (event): event is Extract<DotAgentsMessageEvent, { op: 'message' }> => event.op === 'message' && event.role === MessageRole.USER,
    );
    if (firstUser) {
      resolvedInput =
        typeof firstUser.content === 'string'
          ? firstUser.content.trim()
          : firstUser.content
              .map((part) => (part.type === 'text' && typeof part.text === 'string' ? part.text : ''))
              .join('\n')
              .trim();
    }
  }

  const hasValidPureMarkdownTask =
    messages.length > 0 ||
    zedCompactions.length > 0 ||
    comments.length > 0 ||
    Boolean(sections.output) ||
    Boolean(sections.finalReport) ||
    Boolean(sections.headingTitle && resolvedInput);

  const derivedTitle =
    sections.headingTitle ||
    options?.fallbackTitle?.trim() ||
    deriveFallbackTitleFromMessages(messages) ||
    (resolvedInput ? resolvedInput.split('\n')[0]?.trim().slice(0, 80) : null) ||
    'Task';

  const frontmatterCandidate: Record<string, unknown> =
    rawFrontmatter === null && hasValidPureMarkdownTask
      ? {
          schema: TASK_MARKDOWN_SCHEMA_VERSION,
          title: derivedTitle,
          type: options?.defaultType ?? TaskType.RAW,
          status: sections.output || sections.finalReport || messages.length > 0 ? TaskStatus.COMPLETED : TaskStatus.PENDING,
          created_at: fallbackNow,
          updated_at: fallbackNow,
          ...frontmatter,
        }
      : {
          ...frontmatter,
          ...(hasValidPureMarkdownTask && !frontmatter.title ? { title: derivedTitle } : {}),
          ...(hasValidPureMarkdownTask && !frontmatter.created_at ? { created_at: fallbackNow } : {}),
          ...(hasValidPureMarkdownTask && !frontmatter.updated_at
            ? { updated_at: (typeof frontmatter.created_at === 'string' && frontmatter.created_at) || fallbackNow }
            : {}),
        };

  const parsed = DotAgentsTaskFrontmatterSchema.parse(frontmatterCandidate);

  const mergedCompactions = [...(parsed.compactions ?? [])];
  for (const comp of zedCompactions) {
    if (!mergedCompactions.some((existing) => existing.summary.trim() === comp.summary.trim())) {
      mergedCompactions.push(comp);
    }
  }

  return {
    frontmatter: parsed,
    input: resolvedInput,
    output: sections.output,
    finalReport: sections.finalReport,
    messages,
    compactions: mergedCompactions,
    comments,
  };
}

export function serializeTaskMarkdown(doc: DotAgentsTaskDocument, existingSource?: string | null): string {
  const compactions = doc.compactions ?? doc.frontmatter.compactions ?? [];
  const compact = omitDefaults({ ...doc.frontmatter, compactions, schema: TASK_MARKDOWN_SCHEMA_VERSION }, TASK_DEFAULTS);
  compact.schema = TASK_MARKDOWN_SCHEMA_VERSION;
  compact.title = doc.frontmatter.title;
  compact.status = doc.frontmatter.status;
  compact.created_at = doc.frontmatter.created_at;
  compact.updated_at = doc.frontmatter.updated_at;

  const parts: string[] = [`# ${doc.frontmatter.title}`];
  if (doc.input.trim()) {
    parts.push(doc.input.trim());
  }

  const messages = doc.messages ?? [];
  for (const event of messages) {
    parts.push(serializeChatMessageBlock(event, { includeAgentInHeading: true }));
  }

  if (doc.output?.trim()) {
    parts.push(`${TASK_SECTION_OUTPUT_MARKER}\n## Output\n\n${doc.output.trim()}`);
  }
  if (doc.finalReport?.trim()) {
    parts.push(`${TASK_SECTION_FINAL_REPORT_MARKER}\n## Final Report\n\n${doc.finalReport.trim()}`);
  }

  const comments = doc.comments ?? [];
  if (comments.length > 0) {
    const commentBlocks = comments.map((comment) => serializeTaskCommentBlock(comment, '###'));
    parts.push(`${TASK_SECTION_COMMENTS_MARKER}\n## Comments\n\n${commentBlocks.join('\n\n')}`);
  }

  return serializeFrontmatterMarkdown(compact, parts.join('\n\n'), { existingSource });
}

/**
 * Renders a clean, human-readable Zed-style Markdown view of a task without internal HTML metadata comments.
 */
export function formatTaskAsZedMarkdown(doc: DotAgentsTaskDocument): string {
  const parts: string[] = [`# ${doc.frontmatter.title}`];
  if (doc.input.trim()) {
    parts.push(doc.input.trim());
  }
  for (const event of doc.messages ?? []) {
    if (event.op !== 'message') continue;
    const agentLabel = event.agent ?? event.author ?? null;
    const heading = formatZedRoleHeading(event.role, agentLabel);
    const body = formatMessageBodyAsZedMarkdown({
      role: event.role,
      content: event.content,
      streamParts: event.stream_parts,
      lifecycle: event.lifecycle,
      author: event.author,
      agent: event.agent,
    });
    parts.push(body.trim() ? `${heading}\n\n${body.trimEnd()}` : heading);
  }
  if (doc.output?.trim()) {
    parts.push(`## Output\n\n${doc.output.trim()}`);
  }
  if (doc.finalReport?.trim()) {
    parts.push(`## Final Report\n\n${doc.finalReport.trim()}`);
  }
  const comments = doc.comments ?? [];
  if (comments.length > 0) {
    const renderedComments = comments.map((comment) => {
      const authorLabel = comment.author_name || comment.author_id || comment.author_type;
      const stepTag = comment.step ? ` (step: \`${comment.step}\`)` : '';
      const heading = `### ${authorLabel}${stepTag} — ${formatTimeTag(comment.created_at)}`;
      return comment.body.trim() ? `${heading}\n\n${comment.body.trimEnd()}` : heading;
    });
    parts.push(`## Comments\n\n${renderedComments.join('\n\n')}`);
  }
  return `${parts.join('\n\n')}\n`;
}

// biome-ignore-end lint/style/useNamingConvention: Portable DotAgents YAML/Markdown schemas use snake_case field names.
