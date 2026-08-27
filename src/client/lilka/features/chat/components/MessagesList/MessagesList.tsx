import { type CSSProperties, useMemo } from 'react';
import lilkaLogo from '@/client/lilka/assets/lilka-logo.png';
import { AgencyFlowInline } from '@/client/lilka/components/molecules/AgencyFlowInline';
import { buildEntry } from '@/client/lilka/components/molecules/AgentAgencyPicker/AgentAgencyPicker.helpers';
import { AgentMsg, type AgentMsgPart, type AgentMsgProps, type AgentMsgToolCall } from '@/client/lilka/components/molecules/AgentMsg';
import { UserMsg } from '@/client/lilka/components/molecules/UserMsg';
import { CHAT_CONTENT_MAX_WIDTH } from '@/client/lilka/features/chat/chatLayout';
import { useAutoScroll } from '@/client/lilka/hooks/useAutoScroll';
import type { ConversationStreamingState } from '@/client/lilka/hooks/useConversationStream';
import { trpc } from '@/client/lilka/service';
import { extractStructuredToolErrorMessage, inferToolOutputStatus } from '@/client/lilka/utils/infer-tool-output-status';
import type { ConversationMessageContentPart, ConversationResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';

export interface MessagesListProps {
  conversation: ConversationResponse;
  /** Live streaming state from `useConversationStream`. `null` when idle. */
  streaming: ConversationStreamingState | null;
  /** Optional ordered list of step names for agencies (used by `AgencyFlowInline`). */
  agencySteps?: string[];
}

const fallbackBadgeStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  padding: '2px 8px',
  borderRadius: 6,
  background: 'color-mix(in oklab, var(--lk-warning) 12%, transparent)',
  border: '1px solid color-mix(in oklab, var(--lk-warning) 25%, var(--lk-border))',
  color: 'var(--lk-fg-2)',
  fontSize: 11,
  fontWeight: 500,
  fontFamily: 'var(--lk-ff)',
};

function FallbackBadge({ from, to, providerType }: { from: string; to: string; providerType: 'model' | 'acp' }) {
  return (
    <div style={fallbackBadgeStyle}>
      <span style={{ opacity: 0.7 }}>⚡</span>
      <span>
        Fallback{providerType === 'acp' ? ' ACP' : ''}: {from} → {to}
      </span>
    </div>
  );
}

const fallbackBadgesContainerStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 6,
  marginLeft: 38,
};

const listStyle: CSSProperties = {
  width: '100%',
  maxWidth: CHAT_CONTENT_MAX_WIDTH,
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
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 10,
  padding: 18,
};

const emptyMessageLogoStyle: CSSProperties = {
  width: 72,
  height: 72,
  borderRadius: 16,
  boxShadow: 'var(--lk-sh-2)',
  opacity: 0.9,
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

const segmentDividerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  color: 'var(--lk-fg-3)',
  fontSize: 11,
  fontFamily: 'var(--lk-ff-mono)',
};

function SegmentDivider({ branches }: { branches: Record<string, string> }) {
  const branchNames = [...new Set(Object.values(branches))];
  return (
    <section style={segmentDividerStyle} aria-label={`Continuação na branch ${branchNames.join(', ')}`}>
      <hr style={{ height: 1, flex: 1, margin: 0, border: 0, background: 'var(--lk-border)' }} />
      <span>Continuação em {branchNames.join(' + ') || 'outro workspace'}</span>
      <hr style={{ height: 1, flex: 1, margin: 0, border: 0, background: 'var(--lk-border)' }} />
    </section>
  );
}

type ReviewPart = Extract<ConversationMessageContentPart, { type: 'review-comment' }>;
type IntegrationPart = Extract<ConversationMessageContentPart, { type: 'workspace-integration' }>;

export function semanticMessageParts(content: ConversationResponse['messages'][number]['content']): {
  visibleContent: ConversationResponse['messages'][number]['content'];
  reviews: ReviewPart[];
  integrations: IntegrationPart[];
} {
  if (typeof content === 'string') return { visibleContent: content, reviews: [], integrations: [] };
  return {
    visibleContent: content.filter((part) => part.type === 'text' || part.type === 'file' || part.type === 'image'),
    reviews: content.filter((part): part is ReviewPart => part.type === 'review-comment'),
    integrations: content.filter((part): part is IntegrationPart => part.type === 'workspace-integration'),
  };
}

function ReviewCommentChip({ review }: { review: ReviewPart }) {
  return (
    <details style={{ ...attachmentChipStyle, display: 'block', borderRadius: 8, whiteSpace: 'normal' }}>
      <summary style={{ cursor: 'pointer', listStyle: 'none' }}>
        💬 {review.repositoryRelativePath ? `${review.repositoryRelativePath}/` : ''}
        {review.filePath}:{review.line} · {review.comment}
      </summary>
      <pre style={{ margin: '8px 0 0', maxWidth: 520, overflowX: 'auto', whiteSpace: 'pre-wrap', fontSize: 10 }}>{review.hunk}</pre>
    </details>
  );
}

function IntegrationEvent({ event }: { event: IntegrationPart }) {
  return (
    <details
      style={{
        alignSelf: 'center',
        width: 'min(100%, 620px)',
        padding: '8px 10px',
        border: '1px solid var(--lk-border)',
        borderRadius: 8,
        background: 'var(--lk-bg-2)',
        color: 'var(--lk-fg-2)',
        fontSize: 11,
      }}
    >
      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
        ✓ {event.title} · {event.commitSha.slice(0, 8)} · {event.changedFiles.length} arquivo(s)
      </summary>
      <div style={{ marginTop: 8, display: 'grid', gap: 4, fontFamily: 'var(--lk-ff-mono)', fontSize: 10 }}>
        <span>Checkpoint: {event.checkpointSha.slice(0, 12)}</span>
        <span>Revisão: {event.revisionId}</span>
        {event.changedFiles.map((file) => (
          <span key={file}>• {file}</span>
        ))}
      </div>
    </details>
  );
}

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
  const segmentsQuery = trpc.workspaceLineageRouter.queryConversationWorkspaceSegments.useQuery(
    { conversationId: conversation.id },
    { enabled: Boolean(conversation.id), staleTime: 5_000 },
  );
  const segmentsById = useMemo(() => new Map((segmentsQuery.data ?? []).map((segment) => [segment.id, segment])), [segmentsQuery.data]);
  const streamingPartsCount = streaming?.parts.length ?? 0;
  const streamingAgencyStepsCount = streaming?.agencySteps.length ?? 0;
  const { containerRef } = useAutoScroll([
    streaming?.text,
    streaming?.toolCalls.length,
    streamingPartsCount,
    streamingAgencyStepsCount,
    conversation.messages.length,
  ]);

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

  // Auto-scroll respects when the user has scrolled up (see useAutoScroll).

  const liveAgencySteps = streaming?.agencySteps.length ? streaming.agencySteps.map((step) => step.name) : (agencySteps ?? []);
  const liveActiveIdx = streaming?.agencySteps.length
    ? streaming.agencySteps.findIndex((step) => step.status === 'run')
    : Math.min(assistantCount, Math.max(liveAgencySteps.length - 1, 0));
  const showAgencyFlow = conversation.kind === 'agency' && liveAgencySteps.length > 0;
  const activeIdx = liveActiveIdx >= 0 ? liveActiveIdx : liveAgencySteps.filter((stepName) => Boolean(stepName)).length;

  const hasVisibleMessages = conversation.messages.some((message) => message.role === 'user' || message.role === 'assistant');
  const lastAssistantIndex = conversation.messages.findLastIndex((message) => message.role === 'assistant');

  return (
    <section ref={containerRef} style={scrollerStyle} aria-label="Mensagens da conversa">
      <div style={listStyle} role="log" aria-live="polite" aria-relevant="additions text">
        {showAgencyFlow && (
          <AgencyFlowInline
            agencyName={conversation.targetName ?? 'Agência'}
            agents={liveAgencySteps}
            activeIdx={streaming ? activeIdx : Math.min(assistantCount - 1, liveAgencySteps.length)}
          />
        )}

        {conversation.messages.map((msg, i) => {
          const priorSegmentId = i > 0 ? conversation.messages[i - 1]?.workspaceSegmentId : null;
          const segment = msg.workspaceSegmentId ? segmentsById.get(msg.workspaceSegmentId) : undefined;
          const showSegmentDivider = Boolean(segment && segment.ordinal > 1 && msg.workspaceSegmentId !== priorSegmentId);
          if (msg.role === 'user') {
            const semantic = semanticMessageParts(msg.content);
            const hasVisibleBody = typeof semantic.visibleContent === 'string' ? semantic.visibleContent.trim().length > 0 : semantic.visibleContent.length > 0;
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: persisted messages are append-only, indexed rendering is stable
              <div key={`u-${i}`} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {showSegmentDivider && <SegmentDivider branches={segment?.branches ?? {}} />}
                {hasVisibleBody && <UserMsg text={semantic.visibleContent} />}
                {semantic.reviews.length > 0 && (
                  <fieldset style={{ ...attachmentListStyle, justifyContent: 'flex-end', marginBlock: 0, padding: 0, border: 0 }}>
                    <legend style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>
                      Comentários de revisão anexados
                    </legend>
                    {semantic.reviews.map((review) => (
                      <ReviewCommentChip key={review.id} review={review} />
                    ))}
                  </fieldset>
                )}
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
          const integrations = semanticMessageParts(msg.content).integrations;
          if (integrations.length > 0) {
            return (
              <div key={`integration-${msg.id}`} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {showSegmentDivider && <SegmentDivider branches={segment?.branches ?? {}} />}
                {integrations.map((event) => (
                  <IntegrationEvent key={event.revisionId} event={event} />
                ))}
              </div>
            );
          }
          if (msg.role === 'assistant') {
            // The persisted assistant row can arrive a render before the stream
            // settles. Avoid showing the completed response twice in that small
            // overlap, while keeping partial streaming and prior history visible.
            if (streaming && i === lastAssistantIndex && msg.content === streaming.text) return null;
            const cached = resolvedPartsCache.get(i);
            const parts = cached?.parts;
            const tools = cached?.tools ?? [];
            const persistedFallbacks = msg.providerMetadata?.fallbackEvents as Array<{ from: string; to: string; providerType: 'model' | 'acp' }> | undefined;
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: persisted messages are append-only, indexed rendering is stable
              <div key={`a-${i}`} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {showSegmentDivider && <SegmentDivider branches={segment?.branches ?? {}} />}
                {persistedFallbacks && persistedFallbacks.length > 0 && (
                  <div style={fallbackBadgesContainerStyle}>
                    {persistedFallbacks.map((event, fi) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: fallback events are append-only per message
                      <FallbackBadge key={`fb-${fi}`} from={event.from} to={event.to} providerType={event.providerType} />
                    ))}
                  </div>
                )}
                <AgentMsg
                  agentName={assistantEntry.name}
                  agentColor={assistantEntry.color}
                  agentAvatar={assistantEntry.avatar}
                  body={msg.content}
                  tools={tools}
                  parts={parts}
                  handoff={msg.handoff}
                  usage={msg.usage as AgentMsgProps['usage']}
                  duration={msg.durationMs ? `${(msg.durationMs / 1000).toFixed(1)}s` : undefined}
                  groupByAgent={conversation.kind === 'agency'}
                  hideIdentity={conversation.kind !== 'agency'}
                />
              </div>
            );
          }
          // system / tool roles aren't rendered as bubbles; surface only if non-empty.
          return null;
        })}

        {!hasVisibleMessages && !streaming && (
          <div style={emptyMessageStyle} role="status">
            <img src={lilkaLogo} alt="Lilka" style={emptyMessageLogoStyle} />
          </div>
        )}

        {streaming && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {streaming.fallbackEvents.length > 0 && (
              <div style={fallbackBadgesContainerStyle}>
                {streaming.fallbackEvents.map((event, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: fallback events are append-only during stream
                  <FallbackBadge key={`fallback-${index}`} from={event.from} to={event.to} providerType={event.providerType} />
                ))}
              </div>
            )}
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
              isStreaming
            />
          </div>
        )}
      </div>
    </section>
  );
}

export function resolveAgentMsgParts(msg: ConversationResponse['messages'][number]): AgentMsgPart[] | undefined {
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
        toolCall.status = inferToolOutputStatus(toolCall.out) ?? 'done';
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
      status: part.output ? inferToolOutputStatus(part.output) : undefined,
      errorMessage: extractStructuredToolErrorMessage(part.output),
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
