import { useMemo, useState } from 'react';
import type { Components } from 'react-markdown';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { stripInlineReasoningTags } from '../../../utils/reasoningText';
import { Chip } from '../../atoms/Chip';
import { Icon } from '../../atoms/Icon';
import { messageContentToText, type RenderableMessageContent } from '../MessageContent';
import { type AgentMsgPart, type AgentMsgToolCall, buildMarkdownComponents } from './AgentMsg.helpers';

export type { AgentMsgPart, AgentMsgToolCall } from './AgentMsg.helpers';

export interface AgentMsgProps {
  /** Display name (header bold). */
  agentName: string;
  /** OKLCH (or any CSS) colour for the avatar tile. */
  agentColor: string;
  /** Single glyph rendered inside the avatar tile. */
  agentAvatar: string;
  /** Markdown body — rendered via `react-markdown` + `remark-gfm`. */
  body: RenderableMessageContent;
  /** Legacy aggregate tool calls. New responses should use ordered `parts`. */
  tools?: AgentMsgToolCall[];
  /** Ordered response parts, preserving text/tool/reasoning sequence. */
  parts?: AgentMsgPart[];
  /** Optional handoff banner text (e.g. "Scout passou contexto para Quant"). */
  handoff?: string;
  /** Footer monospace metrics. */
  tokens?: string;
  duration?: string;
  /** Reduces font size — used inside multi-column grids. */
  compact?: boolean;
  /** Groups ordered parts by agent name for agency conversations. */
  groupByAgent?: boolean;
}

/**
 * AgentMsg — agent reply bubble: avatar + name + tool calls toggle + markdown
 * body + handoff banner + operational footer metrics.
 * Mirrors mock `AgentMsg` (chat-mode.jsx:186-239) but renders markdown via
 * `react-markdown` (the mock used inline regex string replacement, which is
 * unsafe and not flexible enough for full GFM support).
 */
export function AgentMsg({
  agentName,
  agentColor,
  agentAvatar,
  body,
  tools = [],
  parts,
  handoff,
  tokens,
  duration,
  compact = false,
  groupByAgent = false,
}: AgentMsgProps) {
  const markdownComponents = buildMarkdownComponents(compact);
  const displayBody = stripInlineReasoningTags(messageContentToText(body));
  const renderParts = useMemo(() => buildRenderParts(parts, displayBody, tools), [parts, displayBody, tools]);

  return (
    <div style={{ display: 'flex', gap: 12 }}>
      <div
        style={{
          width: 26,
          height: 26,
          borderRadius: 5,
          background: agentColor,
          color: '#fff',
          display: 'grid',
          placeItems: 'center',
          fontSize: 14,
          fontFamily: 'var(--lk-ff-mono)',
          flexShrink: 0,
        }}
      >
        {agentAvatar}
      </div>

      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
          <span style={{ fontWeight: 600, fontSize: 12.5 }}>{agentName}</span>
          <Chip style={{ fontSize: 10, height: 16 }}>agente</Chip>
        </div>

        {groupByAgent && renderParts.some((part) => getPartAgentName(part)) ? (
          <AgentPartGroups parts={renderParts} compact={compact} markdownComponents={markdownComponents} />
        ) : (
          <OrderedParts parts={renderParts} compact={compact} markdownComponents={markdownComponents} />
        )}

        {handoff && (
          <div
            style={{
              marginTop: 8,
              padding: '4px 8px',
              background: 'var(--lk-accent-soft)',
              color: 'var(--lk-accent)',
              borderRadius: 5,
              fontSize: 11,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
            }}
          >
            <Icon name="Split" size="sm" />
            {handoff}
          </div>
        )}

        {(tokens || duration) && (
          <div
            style={{
              marginTop: 6,
              display: 'flex',
              gap: 10,
              fontSize: 10.5,
              color: 'var(--lk-fg-3)',
              fontFamily: 'var(--lk-ff-mono)',
            }}
          >
            {duration && <span>{duration}</span>}
            {tokens && <span>{tokens} tok</span>}
          </div>
        )}
      </div>
    </div>
  );
}

function buildRenderParts(parts: AgentMsgPart[] | undefined, displayBody: string, tools: AgentMsgToolCall[]): AgentMsgPart[] {
  if (parts?.length) return parts;
  const result: AgentMsgPart[] = [];
  if (displayBody.trim()) result.push({ type: 'text', text: displayBody });
  for (const toolCall of tools) {
    result.push({ type: 'tool-call', toolCall });
  }
  return result;
}

function OrderedParts({ parts, compact, markdownComponents }: { parts: AgentMsgPart[]; compact: boolean; markdownComponents: Components }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {parts.map((part, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: ordered stream parts are append-only
        <PartView key={index} part={part} compact={compact} markdownComponents={markdownComponents} />
      ))}
    </div>
  );
}

function AgentPartGroups({ parts, compact, markdownComponents }: { parts: AgentMsgPart[]; compact: boolean; markdownComponents: Components }) {
  const groups = groupPartsByAgent(parts);
  return (
    <div style={{ overflowX: groups.length > 1 ? 'auto' : 'visible', paddingBottom: groups.length > 1 ? 4 : 0 }}>
      <div style={{ display: 'flex', gap: 10, width: 'max-content', maxWidth: groups.length === 1 ? '100%' : undefined }}>
        {groups.map((group) => (
          <div
            key={group.name}
            style={{
              flex: groups.length === 1 ? '1 1 auto' : '0 0 min(360px, 82vw)',
              minWidth: groups.length === 1 ? 0 : 260,
              maxWidth: groups.length === 1 ? '100%' : 360,
              border: '1px solid var(--lk-border)',
              borderRadius: 8,
              padding: 10,
              background: 'var(--lk-bg-2)',
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--lk-fg-2)', marginBottom: 8 }}>{group.name}</div>
            <OrderedParts parts={group.parts} compact={compact} markdownComponents={markdownComponents} />
          </div>
        ))}
      </div>
    </div>
  );
}

function PartView({ part, compact, markdownComponents }: { part: AgentMsgPart; compact: boolean; markdownComponents: Components }) {
  if (part.type === 'tool-call') return <ToolCallPart toolCall={part.toolCall} />;
  if (part.type === 'reasoning') return <ReasoningPart text={part.text} isActive={part.isActive} />;
  return (
    <div style={{ fontSize: compact ? 12 : 13.5, lineHeight: 1.65 }}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
        {stripInlineReasoningTags(part.text)}
      </ReactMarkdown>
    </div>
  );
}

function ToolCallPart({ toolCall }: { toolCall: AgentMsgToolCall }) {
  const [open, setOpen] = useState(false);
  return (
    <div
      style={{
        border: '1px solid var(--lk-info-soft)',
        background: 'var(--lk-info-soft)',
        borderRadius: 6,
        fontFamily: 'var(--lk-ff-mono)',
        fontSize: 11,
        overflow: 'hidden',
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        style={{
          width: '100%',
          border: 0,
          background: 'transparent',
          color: 'var(--lk-info)',
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '6px 8px',
          textAlign: 'left',
          cursor: 'pointer',
          fontFamily: 'inherit',
          fontSize: 11,
        }}
        aria-expanded={open}
      >
        <Icon name="Tool" size="sm" />
        <b style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{toolCall.name}</b>
        <span style={{ color: 'var(--lk-fg-3)' }}>{toolCall.out ? 'concluida' : 'chamando'}</span>
        <span style={{ flex: 1 }} />
        <Icon name="Chev" size="sm" style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.12s' }} />
      </button>
      {open && (
        <div style={{ borderTop: '1px solid var(--lk-border)', padding: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <ToolPayload label="input" value={toolCall.input} />
          {toolCall.out && <ToolPayload label="output" value={toolCall.out} />}
        </div>
      )}
    </div>
  );
}

function ToolPayload({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div style={{ color: 'var(--lk-fg-3)', marginBottom: 2 }}>{label}</div>
      <pre style={{ margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: 180, overflowY: 'auto', color: 'var(--lk-fg-2)' }}>{value}</pre>
    </div>
  );
}

function ReasoningPart({ text, isActive }: { text: string; isActive?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ border: '1px solid var(--lk-border)', borderRadius: 6, background: 'var(--lk-bg-2)' }}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="lk-btn lk-ghost lk-sm"
        style={{ width: '100%', justifyContent: 'flex-start', fontSize: 11, color: 'var(--lk-fg-3)' }}
        aria-expanded={open}
      >
        <Icon name="Sparkles" size="sm" />
        Raciocinio{isActive ? ' em andamento' : ''}
        <span style={{ flex: 1 }} />
        <Icon name="Chev" size="sm" style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.12s' }} />
      </button>
      {open && <pre style={{ margin: 0, padding: 8, whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 11, color: 'var(--lk-fg-2)' }}>{text}</pre>}
    </div>
  );
}

function groupPartsByAgent(parts: AgentMsgPart[]): Array<{ name: string; parts: AgentMsgPart[] }> {
  const groups: Array<{ name: string; parts: AgentMsgPart[] }> = [];
  const byName = new Map<string, AgentMsgPart[]>();
  for (const part of parts) {
    const name = getPartAgentName(part) ?? 'Agente';
    const existing = byName.get(name);
    if (existing) {
      existing.push(part);
      continue;
    }
    const groupParts = [part];
    byName.set(name, groupParts);
    groups.push({ name, parts: groupParts });
  }
  return groups;
}

function getPartAgentName(part: AgentMsgPart): string | null | undefined {
  if (part.type === 'tool-call') return part.agentName ?? part.toolCall.agentName;
  return part.agentName;
}
