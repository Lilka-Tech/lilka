import type { Components } from 'react-markdown';
import type { AcpUserPromptAnswer, AcpUserPromptOutcome, AcpUserPromptState } from '@/client/lilka/components/molecules/AcpUserPromptCard/index';
import { Text } from '@/client/lilka/components/ui/text';
import type { ActionSurfaceActivity } from '@/client/lilka/utils/action-surface-activity';
import type { CognitiveOperationActivity } from '@/client/lilka/utils/cognitive-operation-activity';
import { serializeToolPayload } from '@/client/lilka/utils/tool-payload';
import styles from './AgentMsg.helpers.module.css';

export interface AgentMsgCodeModeCall {
  id: string;
  name: string;
  input: string;
  out?: string;
  status?: 'running' | 'done' | 'error';
  startedAt?: string;
  completedAt?: string;
  errorMessage?: string;
}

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
  /** Nested tool calls made by code mode inside this call. */
  children?: AgentMsgCodeModeCall[];
  /** Console output captured from code mode. */
  logs?: string[];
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
  const scaled = (size: number) => (isDocument ? `${size}px` : `calc(${size}px * var(--lk-chat-font-scale, 1))`);
  const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ');
  const paragraphClass = cx(styles.paragraph, isDocument ? styles.paragraphDocument : styles.paragraphChat);
  const listClass = cx(styles.list, isDocument ? styles.listDocument : styles.listChat);
  const headingClass = cx(styles.heading, isDocument ? styles.headingDocument : styles.headingChat);
  const codeInlineClass = cx(styles.codeInline, isDocument ? styles.codeInlineDocument : styles.codeInlineChat);
  const codeBlockClass = cx(styles.codeBlock, isDocument ? styles.codeBlockDocument : styles.codeBlockChat);
  const tableCellMaxWidth = compact ? 220 : isDocument ? 480 : 320;

  return {
    p: ({ children }) => (
      <p className={paragraphClass} style={{ fontSize: scaled(baseFont), margin: isDocument ? '0 0 1.15em' : 0 }} dir="auto">
        {children}
      </p>
    ),
    ul: ({ children }) => (
      <ul className={cx(listClass, styles.listDisc)} style={{ fontSize: scaled(baseFont), listStyleType: 'disc' }}>
        {children}
      </ul>
    ),
    ol: ({ children, start }) => (
      <ol start={start} className={cx(listClass, styles.listDecimal)} style={{ fontSize: scaled(baseFont), listStyleType: 'decimal' }}>
        {children}
      </ol>
    ),
    li: ({ children }) => (
      <li className={styles.listItem} style={{ marginBottom: isDocument ? 6 : 2 }} dir="auto">
        {children}
      </li>
    ),
    h1: ({ children }) =>
      isDocument ? (
        <h1 className={cx(headingClass, styles.headingDocumentTitle)} style={{ fontSize: scaled(26) }}>
          {children}
        </h1>
      ) : (
        <div className={headingClass} style={{ fontSize: scaled(15) }}>
          {children}
        </div>
      ),
    h2: ({ children }) =>
      isDocument ? (
        <h2 className={headingClass} style={{ fontSize: scaled(18) }}>
          {children}
        </h2>
      ) : (
        <div className={headingClass} style={{ fontSize: scaled(13) }}>
          {children}
        </div>
      ),
    h3: ({ children }) =>
      isDocument ? (
        <h3 className={headingClass} style={{ fontSize: scaled(17) }}>
          {children}
        </h3>
      ) : (
        <div className={headingClass} style={{ fontSize: scaled(12) }}>
          {children}
        </div>
      ),
    blockquote: ({ children }) => (
      <blockquote className={cx(styles.blockquote, isDocument ? styles.blockquoteDocument : styles.blockquoteChat)}>{children}</blockquote>
    ),
    hr: () => <hr className={cx(styles.rule, isDocument ? styles.ruleDocument : styles.ruleChat)} />,
    strong: ({ children }) => <strong className={styles.strong}>{children}</strong>,
    em: ({ children }) => <em className={styles.emphasis}>{children}</em>,
    table: ({ children }) => (
      <div className={styles.tableScroll}>
        <table className={styles.table} style={{ fontSize: scaled(baseFont - 0.5) }}>
          {children}
        </table>
      </div>
    ),
    thead: ({ children }) => <thead className={styles.tableHead}>{children}</thead>,
    th: ({ children }) => (
      <th className={cx(styles.tableCell, styles.tableHeaderCell)} style={{ maxWidth: tableCellMaxWidth }}>
        {children}
      </th>
    ),
    td: ({ children }) => (
      <Text as="td" tone="secondary" className={styles.tableCell} style={{ maxWidth: tableCellMaxWidth }}>
        {children}
      </Text>
    ),
    tr: ({ children }) => <tr>{children}</tr>,
    code: ({ children, className }) => {
      const language = extractCodeLanguage(className);
      const text = childrenToPlainText(children);
      const isBlock = Boolean(language);
      if (isBlock && isFlowDiagramText(text, language)) {
        return (
          <code className={cx(codeBlockClass, styles.codeBlockFlow)} style={{ fontSize: scaled(baseFont - 1), border: 0, background: 'transparent' }}>
            <FlowDiagram source={text} compact={compact} />
          </code>
        );
      }
      return (
        <code className={isBlock ? codeBlockClass : codeInlineClass} style={{ fontSize: scaled(baseFont - 1) }}>
          {children}
        </code>
      );
    },
    pre: ({ children }) => <pre className={styles.pre}>{children}</pre>,
    a: ({ children, href }) => (
      <a href={href} target="_blank" rel="noopener noreferrer" className={styles.link} dir="auto">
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
    return <span className={styles.flowFallback}>{source}</span>;
  }

  return (
    <span data-flow-diagram="" className={styles.flowDiagram}>
      <span className={`${styles.flowNodes}${compact ? ` ${styles.flowNodesCompact}` : ''}`}>
        {nodes.map((node, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: parsed diagram nodes are static within a rendered markdown block
          <span key={`${node}-${index}`} className={styles.flowNodeRow}>
            <span data-flow-node="" className={`${styles.flowNode}${compact ? ` ${styles.flowNodeCompact}` : ''}`} style={{ maxWidth: 440 }} title={node}>
              {node}
            </span>
            {index < nodes.length - 1 && (
              <span aria-hidden="true" className={`${styles.flowArrow}${compact ? ` ${styles.flowArrowCompact}` : ''}`}>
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
