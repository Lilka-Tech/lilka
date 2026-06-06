import type { CSSProperties } from 'react';
import type { Components } from 'react-markdown';

export interface AgentMsgToolCall {
  /** Stable tool-call id from the AI stream, when available. */
  id?: string;
  /** Tool identifier (e.g. `fetch_url`). */
  name: string;
  /** Serialized input arguments — display as `name(input)`. */
  input: string;
  /** Optional rendered output summary (e.g. `→ 4.2k linhas`). */
  out?: string;
  /** Optional recovery state from stream/tool events. */
  status?: 'running' | 'done' | 'error' | 'denied';
  errorMessage?: string;
  agentName?: string | null;
  stepName?: string | null;
}

export type AgentMsgPart =
  | { type: 'text'; text: string; agentName?: string | null; stepName?: string | null }
  | { type: 'reasoning'; text: string; isActive?: boolean; agentName?: string | null; stepName?: string | null }
  | { type: 'tool-call'; toolCall: AgentMsgToolCall; agentName?: string | null; stepName?: string | null };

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
  const inputCandidate = r.input ?? r.args ?? '';
  const outCandidate = r.out ?? r.output ?? r.result;
  const statusCandidate = r.status;
  const errorMessageCandidate = r.errorMessage ?? r.error;
  return {
    id: (r.id as string | undefined) ?? (r.toolCallId as string | undefined),
    name,
    input: typeof inputCandidate === 'string' ? inputCandidate : safeJsonString(inputCandidate),
    out: outCandidate === undefined ? undefined : typeof outCandidate === 'string' ? outCandidate : safeJsonString(outCandidate),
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

/**
 * Inline tweaks for `react-markdown` so it matches the mock's spacing and
 * font scale (no plugin-driven CSS file needed for the chat surface).
 */
export function buildMarkdownComponents(compact: boolean): Components {
  const baseFont = compact ? 12 : 13.5;
  const paragraph: CSSProperties = { margin: 0, fontSize: baseFont, lineHeight: 1.65, overflowWrap: 'anywhere' };
  const list: CSSProperties = { margin: '6px 0 6px 18px', padding: 0, fontSize: baseFont, lineHeight: 1.6, overflowWrap: 'anywhere' };
  const heading: CSSProperties = {
    margin: '10px 0 4px',
    fontWeight: 650,
    lineHeight: 1.3,
    color: 'var(--lk-fg)',
    overflowWrap: 'anywhere',
    textWrap: 'pretty',
  };
  const codeInline: CSSProperties = {
    fontFamily: 'var(--lk-ff-mono)',
    fontSize: baseFont - 1,
    background: 'var(--lk-bg-3)',
    padding: '1px 5px',
    borderRadius: 4,
    overflowWrap: 'anywhere',
  };
  const codeBlock: CSSProperties = {
    fontFamily: 'var(--lk-ff-mono)',
    fontSize: baseFont - 1,
    background: 'var(--lk-bg-2)',
    border: '1px solid var(--lk-border)',
    padding: 10,
    borderRadius: 6,
    overflowX: 'auto',
    margin: '6px 0',
    maxWidth: '100%',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
  };
  const tableCell: CSSProperties = {
    padding: '7px 9px',
    borderBottom: '1px solid var(--lk-border)',
    borderRight: '1px solid var(--lk-border)',
    verticalAlign: 'top',
    minWidth: 0,
    maxWidth: compact ? 220 : 320,
    overflowWrap: 'anywhere',
    wordBreak: 'break-word',
  };

  return {
    p: ({ children }) => (
      <p style={paragraph} dir="auto">
        {children}
      </p>
    ),
    ul: ({ children }) => <ul style={list}>{children}</ul>,
    ol: ({ children }) => <ol style={list}>{children}</ol>,
    li: ({ children }) => (
      <li style={{ marginBottom: 2, overflowWrap: 'anywhere' }} dir="auto">
        {children}
      </li>
    ),
    h1: ({ children }) => <div style={{ ...heading, fontSize: 16 }}>{children}</div>,
    h2: ({ children }) => <div style={{ ...heading, fontSize: 14 }}>{children}</div>,
    h3: ({ children }) => <div style={{ ...heading, fontSize: 13 }}>{children}</div>,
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
            fontSize: baseFont - 0.5,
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
      const isBlock = (className ?? '').includes('language-');
      return <code style={isBlock ? codeBlock : codeInline}>{children}</code>;
    },
    pre: ({ children }) => <pre style={{ margin: 0 }}>{children}</pre>,
    a: ({ children, href }) => (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        style={{ color: 'var(--lk-accent)', textDecoration: 'underline', overflowWrap: 'anywhere' }}
        dir="auto"
      >
        {children}
      </a>
    ),
  };
}
