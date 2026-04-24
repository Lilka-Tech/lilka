import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { stripInlineReasoningTags } from '../../../utils/reasoningText';
import { Chip } from '../../atoms/Chip';
import { Icon } from '../../atoms/Icon';
import { messageContentToText, type RenderableMessageContent } from '../MessageContent';
import { type AgentMsgToolCall, buildMarkdownComponents } from './AgentMsg.helpers';

export type { AgentMsgToolCall } from './AgentMsg.helpers';

export interface AgentMsgProps {
  /** Display name (header bold). */
  agentName: string;
  /** OKLCH (or any CSS) colour for the avatar tile. */
  agentColor: string;
  /** Single glyph rendered inside the avatar tile. */
  agentAvatar: string;
  /** Markdown body — rendered via `react-markdown` + `remark-gfm`. */
  body: RenderableMessageContent;
  /** Tool calls to expose under a collapsible toggle. */
  tools?: AgentMsgToolCall[];
  /** Optional handoff banner text (e.g. "Scout passou contexto para Quant"). */
  handoff?: string;
  /** Footer monospace metrics. */
  cost?: string;
  tokens?: string;
  duration?: string;
  /** Reduces font size — used inside multi-column grids. */
  compact?: boolean;
}

/**
 * AgentMsg — agent reply bubble: avatar + name + tool calls toggle + markdown
 * body + handoff banner + footer metrics.
 * Mirrors mock `AgentMsg` (chat-mode.jsx:186-239) but renders markdown via
 * `react-markdown` (the mock used inline regex string replacement, which is
 * unsafe and not flexible enough for full GFM support).
 */
export function AgentMsg({ agentName, agentColor, agentAvatar, body, tools = [], handoff, cost, tokens, duration, compact = false }: AgentMsgProps) {
  const [toolsOpen, setToolsOpen] = useState(false);
  const markdownComponents = buildMarkdownComponents(compact);
  const displayBody = stripInlineReasoningTags(messageContentToText(body));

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

        {tools.length > 0 && (
          <div style={{ marginBottom: 6 }}>
            <button
              type="button"
              onClick={() => setToolsOpen((o) => !o)}
              className="lk-btn lk-ghost lk-sm"
              style={{ padding: '0 6px', height: 22, fontSize: 11, color: 'var(--lk-fg-3)' }}
              aria-expanded={toolsOpen}
            >
              <Icon name="Tool" size="sm" />
              {tools.length} tool call{tools.length > 1 ? 's' : ''}
              <Icon name="Chev" size="sm" style={{ transform: toolsOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.12s' }} />
            </button>
            {toolsOpen && (
              <div style={{ marginTop: 4, display: 'flex', flexDirection: 'column', gap: 4 }}>
                {tools.map((t, i) => (
                  <div
                    // biome-ignore lint/suspicious/noArrayIndexKey: tool calls are append-only and never reordered
                    key={i}
                    style={{
                      padding: '6px 8px',
                      background: 'var(--lk-info-soft)',
                      borderRadius: 5,
                      fontFamily: 'var(--lk-ff-mono)',
                      fontSize: 11,
                    }}
                  >
                    <div style={{ color: 'var(--lk-info)' }}>
                      <b>{t.name}</b>({t.input})
                    </div>
                    {t.out && <div style={{ color: 'var(--lk-fg-2)', marginTop: 2 }}>→ {t.out}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div style={{ fontSize: compact ? 12 : 13.5, lineHeight: 1.65 }}>
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
            {displayBody}
          </ReactMarkdown>
        </div>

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

        {(cost || tokens || duration) && (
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
            {cost && <span>{cost}</span>}
          </div>
        )}
      </div>
    </div>
  );
}
