import { type CSSProperties, useEffect, useMemo, useRef } from 'react';
import { AgencyFlowInline } from '@/client/lilka/components/molecules/AgencyFlowInline';
import { buildEntry } from '@/client/lilka/components/molecules/AgentAgencyPicker/AgentAgencyPicker.helpers';
import { AgentMsg, type AgentMsgPart, type AgentMsgToolCall } from '@/client/lilka/components/molecules/AgentMsg';
import { BlinkDots } from '@/client/lilka/components/molecules/BlinkDots';
import { UserMsg } from '@/client/lilka/components/molecules/UserMsg';
import type { ConversationStreamingState } from '@/client/lilka/hooks/useConversationStream';
import type { ConversationResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';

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
    () => buildEntry({ id: conversation.targetId ?? conversation.id, name: conversation.targetName ?? 'Assistente', role: '', kind: conversation.kind }),
    [conversation.id, conversation.targetId, conversation.targetName, conversation.kind],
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

  const liveAgencySteps = streaming?.agencySteps.length ? streaming.agencySteps.map((step) => step.name) : (agencySteps ?? []);
  const liveActiveIdx = streaming?.agencySteps.length
    ? streaming.agencySteps.findIndex((step) => step.status === 'run')
    : Math.min(assistantCount, Math.max(liveAgencySteps.length - 1, 0));
  const showAgencyFlow = conversation.kind === 'agency' && liveAgencySteps.length > 0;
  const activeIdx = liveActiveIdx >= 0 ? liveActiveIdx : liveAgencySteps.filter((stepName) => Boolean(stepName)).length;

  return (
    <div ref={scrollerRef} style={scrollerStyle}>
      <div style={listStyle}>
        {showAgencyFlow && (
          <AgencyFlowInline
            agencyName={conversation.targetName ?? 'Agência'}
            agents={liveAgencySteps}
            activeIdx={streaming ? activeIdx : Math.min(assistantCount - 1, liveAgencySteps.length)}
          />
        )}

        {conversation.messages.map((msg, i) => {
          if (msg.role === 'user') {
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: persisted messages are append-only, indexed rendering is stable
              <div key={`u-${i}`} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <UserMsg text={msg.content} />
                {msg.attachments && msg.attachments.length > 0 && (
                  <div style={{ marginLeft: 38, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {msg.attachments.map((att) => (
                      <span
                        key={att.id}
                        title={`${att.name} · ${att.mimeType} · ${(att.size / 1024).toFixed(1)} KB`}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          padding: '2px 8px',
                          background: 'var(--lk-bg-2)',
                          border: '1px solid var(--lk-border)',
                          borderRadius: 999,
                          fontSize: 10.5,
                          color: 'var(--lk-fg-2)',
                          fontFamily: 'var(--lk-ff-mono)',
                        }}
                      >
                        📎 {att.name}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          }
          if (msg.role === 'assistant') {
            const tools: AgentMsgToolCall[] = (msg.toolCalls ?? []).map((t) => ({ id: t.id, name: t.name, input: t.input, out: t.output }));
            const parts: AgentMsgPart[] | undefined = msg.parts?.map(toAgentMsgPart);
            return (
              <AgentMsg
                // biome-ignore lint/suspicious/noArrayIndexKey: persisted messages are append-only, indexed rendering is stable
                key={`a-${i}`}
                agentName={assistantEntry.name}
                agentColor={assistantEntry.color}
                agentAvatar={assistantEntry.avatar}
                body={msg.content}
                tools={tools}
                parts={parts}
                handoff={msg.handoff}
                tokens={msg.tokens}
                duration={msg.durationMs ? `${(msg.durationMs / 1000).toFixed(1)}s` : undefined}
                groupByAgent={conversation.kind === 'agency'}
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
              parts={streaming.parts}
              groupByAgent={conversation.kind === 'agency'}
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

function toAgentMsgPart(part: NonNullable<ConversationResponse['messages'][number]['parts']>[number]): AgentMsgPart {
  if (part.type === 'tool-call') {
    const toolCall: AgentMsgToolCall = {
      id: part.id,
      name: part.name,
      input: part.input ?? '',
      out: part.output,
      agentName: part.agentName,
      stepName: part.stepName,
    };
    return { type: 'tool-call', toolCall, agentName: part.agentName, stepName: part.stepName };
  }
  if (part.type === 'reasoning') {
    return { type: 'reasoning', text: part.text, isActive: part.isActive, agentName: part.agentName, stepName: part.stepName };
  }
  return { type: 'text', text: part.text, agentName: part.agentName, stepName: part.stepName };
}
