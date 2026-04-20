import { type CSSProperties, useEffect, useMemo, useRef } from 'react';
import { AgencyFlowInline } from '@/client/lilka/components/molecules/AgencyFlowInline';
import { buildEntry } from '@/client/lilka/components/molecules/AgentAgencyPicker/AgentAgencyPicker.helpers';
import { AgentMsg, type AgentMsgToolCall } from '@/client/lilka/components/molecules/AgentMsg';
import { BlinkDots } from '@/client/lilka/components/molecules/BlinkDots';
import { UserMsg } from '@/client/lilka/components/molecules/UserMsg';
import type { ConversationStreamingState } from '@/client/lilka/hooks/useConversationStream';
import type { ConversationResponse } from '@/server/lilka/conversations/inbound/response-dtos/conversation.response-dto';

export interface MessagesListProps {
  conversation: ConversationResponse;
  /** Live streaming state from `useConversationStream`. `null` when idle. */
  streaming: ConversationStreamingState | null;
  /** Optional ordered list of step names for agencies (used by `AgencyFlowInline`). */
  agencySteps?: string[];
}

const listStyle: CSSProperties = {
  width: '100%',
  maxWidth: 720,
  display: 'flex',
  flexDirection: 'column',
  gap: 22,
};

const scrollerStyle: CSSProperties = {
  flex: 1,
  overflowY: 'auto',
  padding: '32px 20px',
  display: 'flex',
  justifyContent: 'center',
};

/**
 * MessagesList — renders the persisted conversation messages plus an
 * in-flight "ghost" AgentMsg while the stream is active.
 *
 * AgencyFlowInline placement: when the conversation is an agency, render a
 * single strip at the top with `activeIdx = number of assistant messages so
 * far` (clamped to `agents.length`). Per-agent handoff visualization would
 * require per-message agent attribution, which is not yet in the DTO — the
 * current `ConversationMessage` only carries `role` + optional `handoff`
 * label. Documented as a gap; a single top-of-thread strip is the defensible
 * minimum until that metadata lands.
 */
export function MessagesList({ conversation, streaming, agencySteps }: MessagesListProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);

  const assistantEntry = useMemo(
    () => buildEntry({ id: conversation.targetId, name: conversation.targetName ?? 'Assistente', role: '', kind: conversation.kind }),
    [conversation.targetId, conversation.targetName, conversation.kind],
  );

  const assistantCount = useMemo(() => conversation.messages.filter((m) => m.role === 'assistant').length, [conversation.messages]);

  // Auto-scroll to bottom as messages arrive / stream tokens in. The effect
  // body reads the streaming fields so biome's hook-deps rule registers them
  // legitimately (without `_` referencing, it would flag the deps as unused).
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const _ = `${streaming?.text ?? ''}:${streaming?.toolCalls.length ?? 0}:${conversation.messages.length}`;
    void _;
    el.scrollTop = el.scrollHeight;
  }, [streaming?.text, streaming?.toolCalls.length, conversation.messages.length]);

  const showAgencyFlow = conversation.kind === 'agency' && agencySteps && agencySteps.length > 0;
  const activeIdx = showAgencyFlow ? Math.min(assistantCount, (agencySteps?.length ?? 1) - 1) : 0;

  return (
    <div ref={scrollerRef} style={scrollerStyle}>
      <div style={listStyle}>
        {showAgencyFlow && agencySteps && (
          <AgencyFlowInline
            agencyName={conversation.targetName ?? 'Agência'}
            agents={agencySteps}
            activeIdx={streaming ? activeIdx : Math.min(assistantCount - 1, agencySteps.length)}
          />
        )}

        {conversation.messages.map((msg, i) => {
          if (msg.role === 'user') {
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: persisted messages are append-only, indexed rendering is stable
              <UserMsg key={`u-${i}`} text={msg.content} />
            );
          }
          if (msg.role === 'assistant') {
            const tools: AgentMsgToolCall[] = (msg.toolCalls ?? []).map((t) => ({ name: t.name, input: t.input, out: t.output }));
            return (
              <AgentMsg
                // biome-ignore lint/suspicious/noArrayIndexKey: persisted messages are append-only, indexed rendering is stable
                key={`a-${i}`}
                agentName={assistantEntry.name}
                agentColor={assistantEntry.color}
                agentAvatar={assistantEntry.avatar}
                body={msg.content}
                tools={tools}
                handoff={msg.handoff}
                cost={msg.cost}
                tokens={msg.tokens}
                duration={msg.durationMs ? `${(msg.durationMs / 1000).toFixed(1)}s` : undefined}
              />
            );
          }
          // system / tool roles aren't rendered as bubbles; surface only if non-empty.
          return null;
        })}

        {streaming && (
          <div>
            <AgentMsg
              agentName={assistantEntry.name}
              agentColor={assistantEntry.color}
              agentAvatar={assistantEntry.avatar}
              body={streaming.text || '…'}
              tools={streaming.toolCalls}
            />
            <div style={{ marginLeft: 38, marginTop: 4, fontSize: 11, color: 'var(--lk-fg-3)' }}>
              <BlinkDots />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
