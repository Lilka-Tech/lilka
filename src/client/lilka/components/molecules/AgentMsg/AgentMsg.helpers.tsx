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
  return {
    id: (r.id as string | undefined) ?? (r.toolCallId as string | undefined),
    name,
    input: typeof inputCandidate === 'string' ? inputCandidate : safeJsonString(inputCandidate),
    out: outCandidate === undefined ? undefined : typeof outCandidate === 'string' ? outCandidate : safeJsonString(outCandidate),
    agentName: (r.agentName as string | undefined) ?? null,
    stepName: (r.stepName as string | undefined) ?? null,
  };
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
  const paragraph: CSSProperties = { margin: 0, fontSize: baseFont, lineHeight: 1.65 };
  const list: CSSProperties = { margin: '4px 0 4px 18px', padding: 0, fontSize: baseFont, lineHeight: 1.65 };
  const heading: CSSProperties = { margin: '6px 0 2px', fontWeight: 600, lineHeight: 1.3 };
  const codeInline: CSSProperties = {
    fontFamily: 'var(--lk-ff-mono)',
    fontSize: baseFont - 1,
    background: 'var(--lk-bg-3)',
    padding: '1px 5px',
    borderRadius: 4,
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
  };

  return {
    p: ({ children }) => <p style={paragraph}>{children}</p>,
    ul: ({ children }) => <ul style={list}>{children}</ul>,
    ol: ({ children }) => <ol style={list}>{children}</ol>,
    li: ({ children }) => <li style={{ marginBottom: 2 }}>{children}</li>,
    h1: ({ children }) => <div style={{ ...heading, fontSize: 16 }}>{children}</div>,
    h2: ({ children }) => <div style={{ ...heading, fontSize: 14 }}>{children}</div>,
    h3: ({ children }) => <div style={{ ...heading, fontSize: 13 }}>{children}</div>,
    strong: ({ children }) => <strong style={{ fontWeight: 600 }}>{children}</strong>,
    em: ({ children }) => <em style={{ fontStyle: 'italic' }}>{children}</em>,
    code: ({ children, className }) => {
      const isBlock = (className ?? '').includes('language-');
      return <code style={isBlock ? codeBlock : codeInline}>{children}</code>;
    },
    pre: ({ children }) => <pre style={{ margin: 0 }}>{children}</pre>,
    a: ({ children, href }) => (
      <a href={href} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--lk-accent)', textDecoration: 'underline' }}>
        {children}
      </a>
    ),
  };
}
