import type { CSSProperties } from 'react';
import type { Components } from 'react-markdown';
import type { AcpUserPromptAnswer, AcpUserPromptOutcome, AcpUserPromptState } from '@/client/lilka/components/molecules/AcpUserPromptCard/index';
import type { ActionSurfaceActivity } from '@/client/lilka/utils/action-surface-activity';
import type { CognitiveOperationActivity } from '@/client/lilka/utils/cognitive-operation-activity';
import { serializeToolPayload } from '@/client/lilka/utils/tool-payload';

export interface AgentMsgToolCall {
  awaitingConfirmation?: boolean;
  startedAt?: string;
  completedAt?: string;
  /** Stable tool-call id from the AI stream, when available. */
  id?: string;
  /** Tool identifier (e.g. `fetch_url`). */
  name: string;
  /** Serialized input arguments — display as `name(input)`. */
  input: string;
  /** Optional rendered output summary (e.g. `→ 4.2k linhas`). */
  out?: string;
  /** ACP-native tool kind when the provider exposes it (read, fetch, execute, ...). */
  acpKind?: string | null;
  /** Optional recovery state from stream/tool events. */
  status?: 'running' | 'done' | 'error' | 'denied';
  errorMessage?: string;
  agentName?: string | null;
  stepName?: string | null;
}

export interface AgentMsgCompactionActivity {
  id: string;
  kind: 'context-compaction';
  status: 'running' | 'done' | 'error';
  scope: 'preflight' | 'mid-generation';
  iteration: number;
  estimatedInputTokens?: number;
  safeInputTokens?: number;
  summary?: string;
  fallbackUsed?: boolean;
  error?: string;
}
export type AgentMsgActivity = AgentMsgCompactionActivity | CognitiveOperationActivity | ActionSurfaceActivity;

export type AgentMsgPart =
  | { type: 'text'; text: string; agentName?: string | null; stepName?: string | null }
  | { type: 'reasoning'; text: string; isActive?: boolean; agentName?: string | null; stepName?: string | null }
  | { type: 'tool-call'; toolCall: AgentMsgToolCall; agentName?: string | null; stepName?: string | null }
  | { type: 'activity'; activity: AgentMsgActivity; agentName?: string | null; stepName?: string | null }
  | {
      type: 'acp-user-prompt';
      prompt: AcpUserPromptState;
      resolved?: { outcome: AcpUserPromptOutcome; answers?: AcpUserPromptAnswer[] };
    }
  | { type: 'a2ui'; messages: Record<string, unknown>[]; errors?: string[] };

/**
 * Normalize raw tool-call payloads from the stream into the chat-display
 * shape. Accepts the in-flight `ToolCallState` from `useStreamEventHandler`
 * (with `toolName`/`args`/`result`) or anything matching the persisted DTO
 * shape (`name`/`input`/`output`).
 */
export function toAgentMsgToolCall(raw: unknown): AgentMsgToolCall {
  if (!raw || typeof raw !== 'object') {
    return { name: 'tool', input: '' };
  }
  const r = raw as Record<string, unknown>;
  const name = (r.name as string | undefined) ?? (r.toolName as string | undefined) ?? 'tool';
  const inputCandidate = r.input ?? r.args ?? r.rawInput ?? '';
  const outCandidate = r.out ?? r.output ?? r.result;
  const statusCandidate = r.resultStatus ?? r.status;
  const errorMessageCandidate = r.errorMessage ?? r.error;
  return {
    id: (r.id as string | undefined) ?? (r.toolCallId as string | undefined),
    name,
    startedAt: typeof r.startedAt === 'string' ? r.startedAt : undefined,
    completedAt: typeof r.completedAt === 'string' ? r.completedAt : undefined,
    input: typeof inputCandidate === 'string' ? inputCandidate : serializeToolPayload(inputCandidate),
    out: outCandidate === undefined ? undefined : typeof outCandidate === 'string' ? outCandidate : safeJsonString(outCandidate),
    acpKind: typeof r.acpKind === 'string' ? r.acpKind : null,
    status: isAgentMsgToolStatus(statusCandidate) ? statusCandidate : undefined,
    errorMessage: typeof errorMessageCandidate === 'string' ? errorMessageCandidate : undefined,
    agentName: (r.agentName as string | undefined) ?? null,
    stepName: (r.stepName as string | undefined) ?? null,
  };
}

function isAgentMsgToolStatus(value: unknown): value is AgentMsgToolCall['status'] {
  return value === 'running' || value === 'done' || value === 'error' || value === 'denied';
}

function safeJsonString(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export type MarkdownRenderSurface = 'chat' | 'document';

/**
 * Inline tweaks for `react-markdown` — chat uses compact rhythm; document uses
 * readable prose spacing for the code editor preview.
 */
export function buildMarkdownComponents(compact: boolean, surface: MarkdownRenderSurface = 'chat'): Components {
  const isDocument = surface === 'document';
  const baseFont = compact ? 12 : isDocument ? 15 : 13;
  const scaled = (size: number) =>
    isDocument ? `${size}px` : `calc(${size}px * var(--lk-chat-font-scale, 1))`;
  const paragraph: CSSProperties = isDocument
    ? { margin: '0 0 1.15em', fontSize: scaled(baseFont), lineHeight: 1.75, overflowWrap: 'anywhere' }
    : { margin: 0, fontSize: scaled(baseFont), lineHeight: 1.58, overflowWrap: 'anywhere' };
  const list: CSSProperties = isDocument
    ? { margin: '0.4em 0 1.15em', paddingLeft: '1.35em', fontSize: scaled(baseFont), lineHeight: 1.7, overflowWrap: 'anywhere' }
    : { margin: '4px 0 4px 18px', padding: 0, fontSize: scaled(baseFont), lineHeight: 1.55, overflowWrap: 'anywhere' };
  const headingBase: CSSProperties = {
    fontWeight: 650,
    lineHeight: 1.28,
    color: 'var(--lk-fg)',
    overflowWrap: 'anywhere',
    textWrap: 'pretty',
  };
  const heading: CSSProperties = isDocument
    ? { ...headingBase, margin: '1.35em 0 0.55em' }
    : { ...headingBase, margin: '8px 0 3px' };
  const codeInline: CSSProperties = {
    fontFamily: 'var(--lk-ff-mono)',
    fontSize: scaled(baseFont - 1),
    background: 'var(--lk-bg-3)',
    padding: isDocument ? '2px 6px' : '1px 5px',
    borderRadius: 4,
    overflowWrap: 'anywhere',
  };
  const codeBlock: CSSProperties = {
    display: 'block',
    fontFamily: 'var(--lk-ff-mono)',
    fontSize: scaled(baseFont - 1),
    background: 'var(--lk-bg-2)',
    border: '1px solid var(--lk-border)',
    padding: isDocument ? '14px 16px' : 10,
    borderRadius: isDocument ? 8 : 6,
    overflowX: 'auto',
    margin: isDocument ? '1em 0 1.25em' : '6px 0',
    maxWidth: '100%',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    lineHeight: 1.6,
  };
  const tableCell: CSSProperties = {
    padding: '7px 9px',
    borderBottom: '1px solid var(--lk-border)',
    borderRight: '1px solid var(--lk-border)',
    verticalAlign: 'top',
    minWidth: 0,
    maxWidth: compact ? 220 : isDocument ? 480 : 320,
    overflowWrap: 'anywhere',
    wordBreak: 'break-word',
  };

  return {
    p: ({ children }) => (
      <p style={paragraph} dir="auto">
        {children}
      </p>
    ),
    ul: ({ children }) => <ul style={{ ...list, listStyleType: 'disc' }}>{children}</ul>,
    ol: ({ children, start }) => (
      <ol start={start} style={{ ...list, listStyleType: 'decimal' }}>
        {children}
      </ol>
    ),
    li: ({ children }) => (
      <li style={{ marginBottom: isDocument ? 6 : 2, overflowWrap: 'anywhere' }} dir="auto">
        {children}
      </li>
    ),
    h1: ({ children }) =>
      isDocument ? (
        <h1 style={{ ...heading, fontSize: scaled(26), marginTop: '0.2em' }}>{children}</h1>
      ) : (
        <div style={{ ...heading, fontSize: scaled(15) }}>{children}</div>
      ),
    h2: ({ children }) =>
      isDocument ? (
        <h2 style={{ ...heading, fontSize: scaled(20) }}>{children}</h2>
      ) : (
        <div style={{ ...heading, fontSize: scaled(13.5) }}>{children}</div>
      ),
    h3: ({ children }) =>
      isDocument ? (
        <h3 style={{ ...heading, fontSize: scaled(17) }}>{children}</h3>
      ) : (
        <div style={{ ...heading, fontSize: scaled(12.5) }}>{children}</div>
      ),
    blockquote: ({ children }) => (
      <blockquote
        style={{
          margin: isDocument ? '1.1em 0' : '6px 0',
          padding: isDocument ? '0.65em 1em' : '4px 10px',
          borderLeft: `3px solid color-mix(in oklab, var(--lk-accent) 55%, var(--lk-border))`,
          color: 'var(--lk-fg-2)',
          background: isDocument ? 'color-mix(in oklab, var(--lk-bg-2) 70%, transparent)' : undefined,
          borderRadius: isDocument ? '0 8px 8px 0' : undefined,
        }}
      >
        {children}
      </blockquote>
    ),
    hr: () => (
      <hr
        style={{
          border: 0,
          borderTop: '1px solid var(--lk-border)',
          margin: isDocument ? '2em 0' : '10px 0',
        }}
      />
    ),
    strong: ({ children }) => <strong style={{ fontWeight: 600 }}>{children}</strong>,
    em: ({ children }) => <em style={{ fontStyle: 'italic' }}>{children}</em>,
    table: ({ children }) => (
      <div style={{ overflowX: 'auto', maxWidth: '100%', margin: '8px 0 10px', border: '1px solid var(--lk-border)', borderRadius: 8 }}>
        <table
          style={{
            width: '100%',
            maxWidth: '100%',
            borderCollapse: 'separate',
            borderSpacing: 0,
            fontSize: scaled(baseFont - 0.5),
            lineHeight: 1.45,
            tableLayout: 'fixed',
          }}
        >
          {children}
        </table>
      </div>
    ),
    thead: ({ children }) => <thead style={{ background: 'var(--lk-bg-2)' }}>{children}</thead>,
    th: ({ children }) => <th style={{ ...tableCell, color: 'var(--lk-fg)', fontWeight: 650, textAlign: 'left', whiteSpace: 'normal' }}>{children}</th>,
    td: ({ children }) => <td style={{ ...tableCell, color: 'var(--lk-fg-2)' }}>{children}</td>,
    tr: ({ children }) => <tr>{children}</tr>,
    code: ({ children, className }) => {
      const language = extractCodeLanguage(className);
      const text = childrenToPlainText(children);
      const isBlock = Boolean(language);
      if (isBlock && isFlowDiagramText(text, language)) {
        return (
          <code style={{ ...codeBlock, padding: 0, margin: '7px 0', border: 0, background: 'transparent', whiteSpace: 'normal', overflowX: 'visible' }}>
            <FlowDiagram source={text} compact={compact} />
          </code>
        );
      }
      return <code style={isBlock ? codeBlock : codeInline}>{children}</code>;
    },
    pre: ({ children }) => <pre style={{ margin: 0 }}>{children}</pre>,
    a: ({ children, href }) => (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        style={{ color: 'color-mix(in srgb, var(--lk-accent) 70%, var(--lk-fg))', textDecoration: 'underline', overflowWrap: 'anywhere' }}
        dir="auto"
      >
        {children}
      </a>
    ),
  };
}

function extractCodeLanguage(className: string | undefined): string | null {
  const match = className?.match(/language-([a-z0-9_-]+)/i);
  return match?.[1]?.toLowerCase() ?? null;
}

function childrenToPlainText(children: unknown): string {
  if (typeof children === 'string') return children;
  if (Array.isArray(children)) return children.map(childrenToPlainText).join('');
  if (children === null || children === undefined || typeof children === 'boolean') return '';
  return String(children);
}

function isFlowDiagramText(source: string, language: string | null): boolean {
  const normalized = source.trim();
  if (!normalized) return false;
  if (language === 'mermaid') return /^(flowchart|graph)\s+/i.test(normalized);
  if (language !== 'text' && language !== 'txt' && language !== 'plain') return false;
  const lines = normalized
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length < 3) return false;
  const arrowLines = lines.filter((line) => /^[│|]*\s*(↓|→|←|↑|-->|->|=>)\s*[│|]*$/.test(line));
  return arrowLines.length >= 2 && arrowLines.length >= Math.floor(lines.length / 3);
}

function FlowDiagram({ source, compact }: { source: string; compact: boolean }) {
  const nodes = parseFlowNodes(source);
  if (nodes.length < 2) {
    return <span style={{ display: 'block', padding: 10, whiteSpace: 'pre-wrap' }}>{source}</span>;
  }

  return (
    <span
      data-flow-diagram=""
      style={{
        display: 'block',
        padding: 0,
        overflowX: 'auto',
        maxWidth: '100%',
      }}
    >
      <span
        style={{
          display: 'grid',
          justifyItems: 'center',
          gap: compact ? 3 : 4,
          minWidth: 0,
        }}
      >
        {nodes.map((node, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: parsed diagram nodes are static within a rendered markdown block
          <span key={`${node}-${index}`} style={{ display: 'contents' }}>
            <span
              data-flow-node=""
              style={{
                display: 'block',
                width: '100%',
                maxWidth: 440,
                padding: compact ? '5px 9px' : '6px 10px',
                border: '1px solid var(--lk-border)',
                borderRadius: 6,
                background: 'color-mix(in srgb, var(--lk-bg-2) 70%, transparent)',
                color: 'var(--lk-fg)',
                fontFamily: 'var(--lk-ff)',
                fontSize: compact ? 11.5 : 12,
                fontWeight: 550,
                lineHeight: 1.35,
                textAlign: 'center',
                whiteSpace: 'normal',
                overflowWrap: 'anywhere',
              }}
              title={node}
            >
              {node}
            </span>
            {index < nodes.length - 1 && (
              <span
                aria-hidden="true"
                style={{
                  display: 'block',
                  color: 'var(--lk-fg-3)',
                  fontFamily: 'var(--lk-ff)',
                  fontSize: compact ? 13 : 14,
                  lineHeight: 1,
                }}
              >
                ↓
              </span>
            )}
          </span>
        ))}
      </span>
    </span>
  );
}

function parseFlowNodes(source: string): string[] {
  const lines = source
    .trim()
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const mermaidLines = lines.filter((line) => !/^(flowchart|graph)\s+/i.test(line));
  const mermaidNodes = mermaidLines.flatMap(parseMermaidEdgeNodes);
  if (mermaidNodes.length >= 2) return uniqueConsecutive(mermaidNodes);

  return lines.filter((line) => !/^[│|]*\s*(↓|→|←|↑|-->|->|=>)\s*[│|]*$/.test(line));
}

function parseMermaidEdgeNodes(line: string): string[] {
  if (!/(-->|---|->|=>)/.test(line)) return [];
  const [left, right] = line
    .replace(/;$/, '')
    .split(/-->|---|->|=>/)
    .map((part) => part.trim());
  return [extractMermaidNodeLabel(left), extractMermaidNodeLabel(right)].filter((label): label is string => Boolean(label));
}

function extractMermaidNodeLabel(raw: string | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/^[A-Za-z0-9_-]+\s*/, '').trim();
  const bracket = cleaned.match(/^\[("?)(.*?)\1\]$/) ?? cleaned.match(/^\(("?)(.*?)\1\)$/) ?? cleaned.match(/^\{("?)(.*?)\1\}$/);
  const quoted = raw.match(/"([^"]+)"/);
  return bracket?.[2]?.trim() || quoted?.[1]?.trim() || raw.replace(/^[A-Za-z0-9_-]+$/, '').trim() || raw.trim();
}

function uniqueConsecutive(values: string[]): string[] {
  const result: string[] = [];
  for (const value of values) {
    if (value && result.at(-1) !== value) result.push(value);
  }
  return result;
}
