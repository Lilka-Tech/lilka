import { type CSSProperties, useEffect, useMemo, useRef } from 'react';
import { AgencyFlowInline } from '@/client/lilka/components/molecules/AgencyFlowInline';
import { buildEntry } from '@/client/lilka/components/molecules/AgentAgencyPicker/AgentAgencyPicker.helpers';
import { AgentMsg, type AgentMsgPart, type AgentMsgToolCall } from '@/client/lilka/components/molecules/AgentMsg';
import { StreamingIndicator } from '@/client/lilka/components/molecules/StreamingIndicator';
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
  maxWidth: 1170,
  display: 'flex',
  flexDirection: 'column',
  gap: 22,
  minWidth: 0,
};

const scrollerStyle: CSSProperties = {
  flex: 1,
  overflowY: 'auto',
  padding: '32px clamp(16px, 4vw, 48px)',
  display: 'flex',
  justifyContent: 'center',
};

const emptyMessageStyle: CSSProperties = {
  alignSelf: 'center',
  maxWidth: 420,
  padding: 18,
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg-3)',
  fontSize: 13,
  lineHeight: 1.5,
  textAlign: 'center',
};

const attachmentListStyle: CSSProperties = {
  marginLeft: 38,
  display: 'flex',
  flexWrap: 'wrap',
  gap: 6,
  minWidth: 0,
};

const attachmentChipStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  maxWidth: 'min(100%, 360px)',
  padding: '3px 8px',
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
  borderRadius: 999,
  fontSize: 10.5,
  color: 'var(--lk-fg-2)',
  fontFamily: 'var(--lk-ff-mono)',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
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
  const scrollerRef = useRef<HTMLElement>(null);

  const assistantEntry = useMemo(
    () => buildEntry({ id: conversation.targetId ?? conversation.id, name: conversation.targetName ?? 'Assistente', role: '', kind: conversation.kind }),
    [conversation.id, conversation.targetId, conversation.targetName, conversation.kind],
  );

  const assistantCount = useMemo(() => conversation.messages.filter((m) => m.role === 'assistant').length, [conversation.messages]);

  // Pre-compute resolved parts for all assistant messages (avoids O(N) per streaming tick)
  const resolvedPartsCache = useMemo(() => {
    const cache = new Map<number, { parts: AgentMsgPart[] | undefined; tools: AgentMsgToolCall[] }>();
    conversation.messages.forEach((msg, i) => {
      if (msg.role !== 'assistant') return;
      const parts = resolveAgentMsgParts(msg);
      const tools: AgentMsgToolCall[] =
        parts?.filter((p): p is AgentMsgPart & { type: 'tool-call' } => p.type === 'tool-call').map((p) => p.toolCall) ??
        (msg.toolCalls ?? []).map((t) => ({ id: t.id, name: t.name, input: t.input, out: t.output }));
      cache.set(i, { parts, tools });
    });
    return cache;
  }, [conversation.messages]);

  // Auto-scroll to bottom as messages arrive / stream tokens in. The effect
  // body reads the streaming fields so biome's hook-deps rule registers them
  // legitimately (without `_` referencing, it would flag the deps as unused).
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const _ = `${streaming?.text ?? ''}:${streaming?.toolCalls.length ?? 0}:${conversation.messages.length}`;
    void _;
    requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
  }, [streaming?.text, streaming?.toolCalls.length, conversation.messages.length]);

  const liveAgencySteps = streaming?.agencySteps.length ? streaming.agencySteps.map((step) => step.name) : (agencySteps ?? []);
  const liveActiveIdx = streaming?.agencySteps.length
    ? streaming.agencySteps.findIndex((step) => step.status === 'run')
    : Math.min(assistantCount, Math.max(liveAgencySteps.length - 1, 0));
  const showAgencyFlow = conversation.kind === 'agency' && liveAgencySteps.length > 0;
  const activeIdx = liveActiveIdx >= 0 ? liveActiveIdx : liveAgencySteps.filter((stepName) => Boolean(stepName)).length;

  const hasVisibleMessages = conversation.messages.some((message) => message.role === 'user' || message.role === 'assistant');

  return (
    <section ref={scrollerRef} style={scrollerStyle} aria-label="Mensagens da conversa">
      <div style={listStyle} role="log" aria-live="polite" aria-relevant="additions text">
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
                  <fieldset style={{ ...attachmentListStyle, marginBlock: 0, padding: 0, border: 0 }}>
                    <legend style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Anexos da mensagem</legend>
                    {msg.attachments.map((att) => (
                      <span key={att.id} title={`${att.name} · ${att.mimeType} · ${(att.size / 1024).toFixed(1)} KB`} style={attachmentChipStyle}>
                        <span aria-hidden="true">📎</span>
                        <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{att.name}</span>
                      </span>
                    ))}
                  </fieldset>
                )}
              </div>
            );
          }
          if (msg.role === 'assistant') {
            const cached = resolvedPartsCache.get(i);
            const parts = cached?.parts;
            const tools = cached?.tools ?? [];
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
                usage={msg.usage as any}
                duration={msg.durationMs ? `${(msg.durationMs / 1000).toFixed(1)}s` : undefined}
                groupByAgent={conversation.kind === 'agency'}
                hideIdentity={conversation.kind !== 'agency'}
              />
            );
          }
          // system / tool roles aren't rendered as bubbles; surface only if non-empty.
          return null;
        })}

        {!hasVisibleMessages && !streaming && (
          <div style={emptyMessageStyle} role="status">
            Envie a primeira mensagem para iniciar esta conversa.
          </div>
        )}

        {streaming && (
          <div role="status" aria-label="Resposta em andamento">
            <StreamingIndicator />
            <AgentMsg
              agentName={assistantEntry.name}
              agentColor={assistantEntry.color}
              agentAvatar={assistantEntry.avatar}
              body={streaming.text}
              tools={streaming.toolCalls}
              parts={streaming.parts}
              usage={streaming.usage}
              groupByAgent={conversation.kind === 'agency'}
              hideIdentity={conversation.kind !== 'agency'}
            />
          </div>
        )}
      </div>
    </section>
  );
}

function resolveAgentMsgParts(msg: ConversationResponse['messages'][number]): AgentMsgPart[] | undefined {
  if (msg.parts?.length) return msg.parts.map(toAgentMsgPart);
  if (!msg.streamParts?.length) return undefined;

  const parts: AgentMsgPart[] = [];
  const toolPartByKey = new Map<string, AgentMsgPart & { type: 'tool-call' }>();
  let currentReasoning: (AgentMsgPart & { type: 'reasoning' }) | null = null;
  let currentText: (AgentMsgPart & { type: 'text' }) | null = null;

  for (const raw of msg.streamParts) {
    if (!raw || typeof raw !== 'object') continue;
    const part = raw as Record<string, unknown>;
    const type = typeof part.type === 'string' ? part.type : '';

    if (type === 'text-delta') {
      const text = typeof part.text === 'string' ? part.text : '';
      if (!text) continue;
      if (!currentText && text.trim().length === 0) continue;
      if (!currentText) {
        currentText = { type: 'text', text };
        parts.push(currentText);
      } else {
        currentText.text += text;
      }
      currentReasoning = null;
      continue;
    }

    if (type === 'reasoning-delta' || type === 'reasoning') {
      const text = typeof part.text === 'string' ? part.text : '';
      if (!text) continue;
      if (!currentReasoning && text.trim().length === 0) continue;
      if (!currentReasoning) {
        currentReasoning = { type: 'reasoning', text };
        parts.push(currentReasoning);
      } else {
        currentReasoning.text += text;
      }
      currentText = null;
      continue;
    }

    if (
      type === 'tool-call' ||
      type === 'tool-result' ||
      type === 'tool-error' ||
      type === 'tool-output-available' ||
      type === 'tool-output-error' ||
      type === 'tool-output-denied'
    ) {
      const id = textValue(part.toolCallId) ?? textValue(part.id);
      const name = textValue(part.toolName) ?? textValue(part.name) ?? id ?? 'tool';
      const key = id ?? name;
      const existing = toolPartByKey.get(key);
      const toolCall: AgentMsgToolCall = existing?.toolCall ?? {
        id,
        name,
        input: stringifyPayload(part.input ?? part.args ?? ''),
      };

      toolCall.name = name;
      if (part.input !== undefined || part.args !== undefined) toolCall.input = stringifyPayload(part.input ?? part.args ?? '');
      if (type === 'tool-result' || type === 'tool-output-available') {
        toolCall.out = stringifyPayload(part.output ?? part.result ?? '');
        toolCall.status = 'done';
      }
      if (type === 'tool-error' || type === 'tool-output-error' || type === 'tool-output-denied') {
        const fallback = type === 'tool-output-denied' ? 'A saída da ferramenta foi negada.' : 'A execução da ferramenta falhou.';
        const message = errorTextValue(part.error) ?? errorTextValue(part.errorText) ?? errorTextValue(part.output) ?? fallback;
        toolCall.out = stringifyPayload({ error: message });
        toolCall.status = type === 'tool-output-denied' ? 'denied' : 'error';
        toolCall.errorMessage = message;
      }

      if (existing) {
        existing.toolCall = toolCall;
      } else {
        const next: AgentMsgPart & { type: 'tool-call' } = { type: 'tool-call', toolCall };
        toolPartByKey.set(key, next);
        parts.push(next);
      }
      currentReasoning = null;
      currentText = null;
    }
  }

  const meaningfulParts = parts.filter((part) => part.type === 'tool-call' || part.text.trim().length > 0);
  return meaningfulParts.length ? meaningfulParts : undefined;
}

function toAgentMsgPart(part: NonNullable<ConversationResponse['messages'][number]['parts']>[number]): AgentMsgPart {
  if (part.type === 'tool-call') {
    const toolCall: AgentMsgToolCall = {
      id: part.id,
      name: part.name,
      input: part.input ?? '',
      out: part.output,
      status: inferToolStatus(part.output),
      errorMessage: inferToolErrorMessage(part.output),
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

function textValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}

function errorTextValue(value: unknown): string | undefined {
  const text = textValue(value);
  if (text) return text;
  if (!value || typeof value !== 'object') return undefined;

  const record = value as Record<string, unknown>;
  const message =
    textValue(record.message) ??
    textValue(record.errorText) ??
    textValue(record.error) ??
    textValue(record.reason) ??
    errorTextValue(record.cause) ??
    errorTextValue(record.response);
  if (message) return message;

  const status = scalarTextValue(record.status) ?? scalarTextValue(record.statusCode);
  const code = scalarTextValue(record.code);
  if (status || code) return [status ? `status ${status}` : undefined, code].filter(Boolean).join(': ');

  return undefined;
}

function scalarTextValue(value: unknown): string | undefined {
  if (typeof value === 'number') return String(value);
  return textValue(value);
}

function stringifyPayload(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function inferToolStatus(output: string | undefined): AgentMsgToolCall['status'] {
  if (!output) return undefined;
  const lower = output.toLowerCase();
  if (lower.includes('denied') || lower.includes('permission')) return 'denied';
  if (/\b(error|failed|failure|timeout|timed out|enoent|not found)\b/i.test(output)) return 'error';
  return 'done';
}

function inferToolErrorMessage(output: string | undefined): string | undefined {
  if (!output) return undefined;
  try {
    const parsed = JSON.parse(output) as unknown;
    if (parsed && typeof parsed === 'object') {
      const record = parsed as Record<string, unknown>;
      const error = record.error ?? record.message ?? record.errorText;
      if (typeof error === 'string' && error.trim()) return error.trim();
    }
  } catch {
    // Plain-text output is handled below.
  }
  return inferToolStatus(output) === 'error' || inferToolStatus(output) === 'denied' ? output.slice(0, 600) : undefined;
}
