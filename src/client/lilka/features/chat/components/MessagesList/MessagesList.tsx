import lilkaLogo from '@brand/logo-mark.jpeg';
import { type CSSProperties, Fragment, type ReactNode, useMemo, useRef } from 'react';
import { type AcpUserPromptAnswer, AcpUserPromptCard, type AcpUserPromptOutcome } from '@/client/lilka/components/molecules/AcpUserPromptCard/index';
import { AgencyFlowInline } from '@/client/lilka/components/molecules/AgencyFlowInline';
import { buildEntry } from '@/client/lilka/components/molecules/AgentAgencyPicker/AgentAgencyPicker.helpers';
import {
  AgentMsg,
  type AgentMsgPart,
  type AgentMsgProps,
  type AgentMsgToolCall,
  MessageCommentContext,
  type ResponseCommentWrapper,
} from '@/client/lilka/components/molecules/AgentMsg';
import { messageContentToText } from '@/client/lilka/components/molecules/MessageContent';
import { UserMsg } from '@/client/lilka/components/molecules/UserMsg';
import { conversationReadabilityStyle, useConversationReadability } from '@/client/lilka/contexts/ConversationReadabilityContext';
import { CHAT_CONTENT_MAX_WIDTH } from '@/client/lilka/features/chat/chatLayout';
import { useAutoScroll } from '@/client/lilka/hooks/useAutoScroll';
import type { ConversationStreamingState } from '@/client/lilka/hooks/useConversationStream';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import { extractStructuredToolErrorMessage, inferToolOutputStatus } from '@/client/lilka/utils/infer-tool-output-status';
import { mergeToolCallInput } from '@/client/lilka/utils/tool-payload';
import type { ConversationResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import type { ConversationContextCheckpoint } from '@/server/shared/types/message-generation.type';
import { MessageSelectionLayer } from './MessageSelectionLayer';

export interface MessagesListProps {
  conversation: ConversationResponse;
  /** Live streaming state from `useConversationStream`. `null` when idle. */
  streaming: ConversationStreamingState | null;
  /** Optional ordered list of step names for agencies (used by `AgencyFlowInline`). */
  agencySteps?: string[];
  onRespondToAcpUserPrompt?: (input: { outcome: AcpUserPromptOutcome; answers?: AcpUserPromptAnswer[] }) => void | Promise<void>;
}

const fallbackBadgeStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  padding: '10px 12px',
  borderRadius: 6,
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
  color: 'var(--lk-fg-2)',
  fontSize: 11,
  fontWeight: 500,
  fontFamily: 'var(--lk-ff)',
};

function FallbackBadge({ from, to }: { from: string; to: string; providerType: 'model' | 'acp'; reason?: string }) {
  return (
    <div style={fallbackBadgeStyle} role="note" aria-label={uiText('components.fallback.used.d3596c')}>
      <span style={{ opacity: 0.7 }}>⚡</span>
      <span>
        {uiText('components.fallback.used.4e39bc')} {from || uiText('chat.source.unavailable.f95147')} → {to || uiText('chat.destination.unavailable.ab6c48')}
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
  overflowX: 'hidden',
  minHeight: 0,
  minWidth: 0,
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

export function messageRecordedDuration(message: ConversationResponse['messages'][number]): string | undefined {
  const start = message.generationStartedAt ?? message.firstPartAt;
  const end = message.completedAt ?? message.failedAt ?? message.cancelledAt;
  if (start && end) {
    const elapsed = new Date(end).getTime() - new Date(start).getTime();
    if (Number.isFinite(elapsed) && elapsed >= 0) return `${(elapsed / 1000).toFixed(1)}s`;
  }
  return typeof message.durationMs === 'number' && message.durationMs >= 0 ? `${(message.durationMs / 1000).toFixed(1)}s` : undefined;
}

export function semanticMessageContent(content: ConversationResponse['messages'][number]['content']) {
  return content;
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
export function MessagesList({ conversation, streaming, agencySteps, onRespondToAcpUserPrompt }: MessagesListProps) {
  const readability = conversationReadabilityStyle(useConversationReadability().preference);
  const streamingPartsCount = streaming?.parts.length ?? 0;
  const streamingAgencyStepsCount = streaming?.agencySteps.length ?? 0;
  const { containerRef, isUserAtTop, hasNewContent, scrollToBottom } = useAutoScroll(
    [streaming?.text, streaming?.toolCalls.length, streamingPartsCount, streamingAgencyStepsCount, conversation.messages.length],
    conversation.id,
  );

  const assistantEntry = useMemo(
    () =>
      buildEntry({
        id: conversation.targetId ?? conversation.id,
        name: conversation.targetName ?? uiText('components.assistant.4bd9b3'),
        role: '',
        kind: conversation.kind,
      }),
    [conversation.id, conversation.targetId, conversation.targetName, conversation.kind],
  );

  const streamingIdentity = useRef<{
    key: string;
    entry: typeof assistantEntry;
  } | null>(null);
  const streamingKey = streaming ? `${conversation.id}:${streaming.runId ?? 'active'}` : null;
  if (!streamingKey) streamingIdentity.current = null;
  else if (streamingIdentity.current?.key !== streamingKey) streamingIdentity.current = { key: streamingKey, entry: assistantEntry };
  const runningAssistantEntry = streamingIdentity.current?.entry ?? assistantEntry;

  const assistantCount = useMemo(() => conversation.messages.filter((m) => m.role === 'assistant').length, [conversation.messages]);

  // Pre-compute resolved parts for all assistant messages (avoids O(N) per streaming tick)
  const resolvedPartsCache = useMemo(() => {
    const cache = new Map<number, { parts: AgentMsgPart[] | undefined; tools: AgentMsgToolCall[] }>();
    conversation.messages.forEach((msg, i) => {
      if (msg.role !== 'assistant') return;
      const parts = resolveAgentMsgParts(msg);
      const toolsFromParts = parts?.filter((p): p is AgentMsgPart & { type: 'tool-call' } => p.type === 'tool-call').map((p) => p.toolCall) ?? [];
      const tools: AgentMsgToolCall[] =
        toolsFromParts.length > 0
          ? toolsFromParts
          : (msg.toolCalls ?? []).map((t) => ({
              id: t.id,
              name: t.name,
              input: t.input,
              out: t.output,
            }));
      cache.set(i, { parts, tools });
    });
    return cache;
  }, [conversation.messages]);

  // Stable comment-wrapper per assistant message. Building the wrapper inline in the
  // render map would create a fresh function on every render, invalidating the
  // MessageCommentContext consumers (every ResponsePart) each streaming tick. We
  // memoize one stable wrapper per message id, keyed by conversation id, so the
  // Provider value is referentially stable across renders.
  const commentWrapperByMessageId = useMemo(() => {
    const map = new Map<string, ResponseCommentWrapper>();
    for (const msg of conversation.messages) {
      if (msg.role !== 'assistant') continue;
      map.set(msg.id, ({ source, children }) => (
        <MessageSelectionLayer source={source} conversationId={conversation.id} messageId={msg.id}>
          {children}
        </MessageSelectionLayer>
      ));
    }
    return map;
  }, [conversation.id, conversation.messages]);

  // Auto-scroll respects when the user has scrolled up (see useAutoScroll).

  const liveAgencySteps = streaming?.agencySteps.length ? streaming.agencySteps.map((step) => step.name) : (agencySteps ?? []);
  const liveActiveIdx = streaming?.agencySteps.length
    ? streaming.agencySteps.findIndex((step) => step.status === 'run')
    : Math.min(assistantCount, Math.max(liveAgencySteps.length - 1, 0));
  const showAgencyFlow = conversation.kind === 'agency' && liveAgencySteps.length > 0;
  const activeIdx = liveActiveIdx >= 0 ? liveActiveIdx : liveAgencySteps.filter((stepName) => Boolean(stepName)).length;

  const hasVisibleMessages = conversation.messages.some((message) => message.role === 'user' || message.role === 'assistant');
  const lastAssistantIndex = conversation.messages.findLastIndex((message) => message.role === 'assistant');
  const contextCheckpoints = useMemo(() => {
    const merged = new Map<string, ConversationContextCheckpoint>();
    for (const checkpoint of conversation.contextCheckpoints ?? []) {
      merged.set(checkpoint.id, {
        ...checkpoint,
        createdAt: new Date(checkpoint.createdAt).toISOString(),
      });
    }
    for (const checkpoint of streaming?.contextCheckpoints ?? []) merged.set(checkpoint.id, checkpoint);
    return [...merged.values()].sort((left, right) => left.version - right.version);
  }, [conversation.contextCheckpoints, streaming?.contextCheckpoints]);
  const checkpointsByAnchor = useMemo(() => {
    const result = new Map<string, ConversationContextCheckpoint[]>();
    for (const checkpoint of contextCheckpoints) {
      if (!checkpoint.coveredUntilMessageId) continue;
      const existing = result.get(checkpoint.coveredUntilMessageId) ?? [];
      existing.push(checkpoint);
      result.set(checkpoint.coveredUntilMessageId, existing);
    }
    return result;
  }, [contextCheckpoints]);
  const unanchoredCheckpoints = contextCheckpoints.filter(
    (checkpoint) => !checkpoint.coveredUntilMessageId || !conversation.messages.some((message) => message.id === checkpoint.coveredUntilMessageId),
  );
  const degradedBeforeMessage = useMemo(() => {
    const result = new Map<string, ConversationContextCheckpoint[]>();
    for (const checkpoint of unanchoredCheckpoints) {
      const nextMessage = conversation.messages.find((message) => new Date(message.createdAt).getTime() > new Date(checkpoint.createdAt).getTime());
      if (!nextMessage) continue;
      const existing = result.get(nextMessage.id) ?? [];
      existing.push(checkpoint);
      result.set(nextMessage.id, existing);
    }
    return result;
  }, [conversation.messages, unanchoredCheckpoints]);
  const trailingDegradedCheckpoints = unanchoredCheckpoints.filter(
    (checkpoint) => !conversation.messages.some((message) => new Date(message.createdAt).getTime() > new Date(checkpoint.createdAt).getTime()),
  );

  return (
    <div className="lk-conversation-reading">
      <section ref={containerRef} style={{ ...scrollerStyle, ...readability }} aria-label={uiText('chat.conversation.messages.0c3607')}>
        <div style={{ ...listStyle, gap: 'var(--lk-chat-message-gap, 22px)' }} role="log" aria-live="polite" aria-relevant="additions text">
          {showAgencyFlow && (
            <AgencyFlowInline
              agencyName={conversation.targetName ?? uiText('components.agency.0a20ba')}
              agents={liveAgencySteps}
              activeIdx={streaming ? activeIdx : Math.min(assistantCount - 1, liveAgencySteps.length)}
            />
          )}

          {conversation.messages.map((msg, i) => {
            const checkpointEvents = checkpointsByAnchor.get(msg.id) ?? [];
            const degradedEvents = degradedBeforeMessage.get(msg.id) ?? [];
            let messageNode: ReactNode = null;
            if (msg.role === 'user') {
              const visibleContent = semanticMessageContent(msg.content);
              const hasVisibleBody = typeof visibleContent === 'string' ? visibleContent.trim().length > 0 : visibleContent.length > 0;
              messageNode = (
                // biome-ignore lint/suspicious/noArrayIndexKey: persisted messages are append-only, indexed rendering is stable
                <div key={`u-${i}`} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {hasVisibleBody && <UserMsg text={visibleContent} />}
                  {msg.attachments && msg.attachments.length > 0 && (
                    <fieldset
                      style={{
                        ...attachmentListStyle,
                        marginBlock: 0,
                        padding: 0,
                        border: 0,
                      }}
                    >
                      <legend
                        style={{
                          position: 'absolute',
                          width: 1,
                          height: 1,
                          overflow: 'hidden',
                          clip: 'rect(0 0 0 0)',
                        }}
                      >
                        {uiText('components.message.attachments.5385c4')}
                      </legend>
                      {msg.attachments.map((att) => (
                        <span key={att.id} title={`${att.name} · ${att.mimeType} · ${(att.size / 1024).toFixed(1)} KB`} style={attachmentChipStyle}>
                          <span aria-hidden="true">📎</span>
                          <span
                            style={{
                              minWidth: 0,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {att.name}
                          </span>
                        </span>
                      ))}
                    </fieldset>
                  )}
                </div>
              );
            }
            if (msg.role === 'assistant') {
              // The persisted assistant row can arrive a render before the stream
              // settles. Avoid showing the completed response twice in that small
              // overlap, while keeping partial streaming and prior history visible.
              const hideDuplicate = Boolean(streaming && i === lastAssistantIndex && shouldHideDuplicatePersistedAssistant(msg, streaming));
              if (!hideDuplicate) {
                const origin = msg.providerMetadata?.agent as { id?: unknown; name?: unknown } | undefined;
                const messageAgent = buildEntry({
                  id: typeof origin?.id === 'string' ? origin.id : msg.id,
                  name: typeof origin?.name === 'string' ? origin.name : uiText('components.assistant.4bd9b3'),
                  role: '',
                  kind: conversation.kind,
                });
                const cached = resolvedPartsCache.get(i);
                const parts = cached?.parts;
                const tools = cached?.tools ?? [];
                const persistedFallbacks = msg.providerMetadata?.fallbackEvents as
                  | Array<{
                      from: string;
                      to: string;
                      providerType: 'model' | 'acp';
                      reason?: string;
                    }>
                  | undefined;
                messageNode = (
                  // biome-ignore lint/suspicious/noArrayIndexKey: persisted messages are append-only, indexed rendering is stable
                  <div key={`a-${i}`} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {persistedFallbacks && persistedFallbacks.length > 0 && (
                      <div style={fallbackBadgesContainerStyle}>
                        {persistedFallbacks.map((event, fi) => (
                          // biome-ignore lint/suspicious/noArrayIndexKey: fallback events are append-only per message
                          <FallbackBadge key={`fb-${fi}`} from={event.from} to={event.to} providerType={event.providerType} reason={event.reason} />
                        ))}
                      </div>
                    )}
                    <MessageCommentContext.Provider value={streaming && i === lastAssistantIndex ? null : (commentWrapperByMessageId.get(msg.id) ?? null)}>
                      <AgentMsg
                        projectId={conversation.projectId}
                        executionKey={`${conversation.projectId ?? 'global'}:${conversation.id}:${msg.generationRunId ?? msg.id}`}
                        executionStatus={
                          msg.lifecycleStatus === 'failed'
                            ? 'error'
                            : msg.lifecycleStatus === 'accepted'
                              ? 'pending'
                              : msg.lifecycleStatus === 'generating'
                                ? 'running'
                                : msg.lifecycleStatus === 'legacy'
                                  ? undefined
                                  : msg.lifecycleStatus
                        }
                        agentName={messageAgent.name}
                        agentColor={messageAgent.color}
                        agentAvatar={messageAgent.avatar}
                        body={msg.content}
                        tools={tools}
                        parts={parts}
                        handoff={msg.handoff}
                        usage={msg.usage as AgentMsgProps['usage']}
                        generationMetrics={msg.providerMetadata?.lilkaGenerationMetrics}
                        duration={messageRecordedDuration(msg)}
                        groupByAgent={conversation.kind === 'agency'}
                        hideIdentity={conversation.kind !== 'agency'}
                      />
                    </MessageCommentContext.Provider>
                  </div>
                );
              }
            }
            if (!messageNode && checkpointEvents.length === 0 && degradedEvents.length === 0) return null;
            return (
              <Fragment key={msg.id}>
                {degradedEvents.map((checkpoint) => (
                  <ContextCheckpointDivider key={checkpoint.id} checkpoint={checkpoint} degraded />
                ))}
                {messageNode}
                {checkpointEvents.map((checkpoint) => (
                  <ContextCheckpointDivider key={checkpoint.id} checkpoint={checkpoint} />
                ))}
              </Fragment>
            );
          })}

          {trailingDegradedCheckpoints.map((checkpoint) => (
            <ContextCheckpointDivider key={checkpoint.id} checkpoint={checkpoint} degraded />
          ))}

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
                    <FallbackBadge key={`fallback-${index}`} from={event.from} to={event.to} providerType={event.providerType} reason={event.reason} />
                  ))}
                </div>
              )}
              <AgentMsg
                projectId={conversation.projectId}
                executionKey={streaming.runId ? `${conversation.projectId ?? 'global'}:${conversation.id}:${streaming.runId}` : undefined}
                executionStatus="running"
                progress={streaming.progress}
                agentName={runningAssistantEntry.name}
                agentColor={runningAssistantEntry.color}
                agentAvatar={runningAssistantEntry.avatar}
                body={streaming.text}
                tools={streaming.toolCalls}
                parts={streaming.parts}
                usage={streaming.usage}
                groupByAgent={conversation.kind === 'agency'}
                hideIdentity={conversation.kind !== 'agency'}
                isStreaming
                awaitingToolCallId={streaming.acpUserPrompt?.toolCallId}
                awaitingUserPrompt={streaming.acpUserPrompt?.status === 'pending' || streaming.acpUserPrompt?.status === 'submitting'}
              />
              {streaming.acpUserPrompt ? (
                <AcpUserPromptCard
                  prompt={streaming.acpUserPrompt}
                  disabled={streaming.acpUserPrompt.status === 'submitting' || !onRespondToAcpUserPrompt}
                  onSubmit={onRespondToAcpUserPrompt ?? (() => undefined)}
                />
              ) : null}
            </div>
          )}
        </div>
      </section>
      {isUserAtTop && (
        <button type="button" className="lk-conversation-reading__end" onClick={scrollToBottom}>
          {hasNewContent ? uiText('chat.new.messages.jump.to.bottom.18069d') : uiText('chat.jump.to.bottom.4f4ae8')}
        </button>
      )}
    </div>
  );
}

function ContextCheckpointDivider({ checkpoint, degraded = false }: { checkpoint: ConversationContextCheckpoint; degraded?: boolean }) {
  const reduction = checkpoint.tokensBefore > 0 ? Math.max(0, checkpoint.tokensBefore - checkpoint.tokensAfter) : null;
  return (
    <section role="status" aria-label={uiText('chat.summarized.context.version.246b2a', { value0: checkpoint.version })} style={checkpointStyle}>
      <div aria-hidden="true" style={checkpointRuleStyle} />
      <details open style={{ width: '100%' }}>
        <summary style={checkpointSummaryStyle}>
          <span>{uiText('components.summarized.context.ce3ed2')}</span>
          <span style={checkpointMetaStyle}>
            {checkpoint.sourceMessageCount} {uiText('components.messages.725711')}
            {reduction !== null ? uiText('chat.tokens.freed.2eaadb', { value0: reduction.toLocaleString(UI_LOCALE) }) : ''}
          </span>
        </summary>
        <div style={checkpointBodyStyle}>
          <pre style={checkpointTextStyle}>{checkpoint.summary}</pre>
          {checkpoint.fallbackUsed && (
            <p style={checkpointWarningStyle}>{uiText('chat.automatic.summarization.failed.this.is.the.fallback.that.was.84cc13')}</p>
          )}
          {checkpoint.continuity === 'not_retransmitted' && (
            <p style={checkpointWarningStyle}>{uiText('chat.lilka.did.not.resend.the.previous.messages.the.acp.7b1ba0')}</p>
          )}
          {degraded && <p style={checkpointWarningStyle}>{uiText('chat.the.reference.message.is.unavailable.this.event.s.position.9832de')}</p>}
        </div>
      </details>
    </section>
  );
}

const checkpointStyle: CSSProperties = {
  width: `min(100%, ${CHAT_CONTENT_MAX_WIDTH}px)`,
  margin: '8px auto',
  color: 'var(--lk-fg-2)',
  fontSize: 12,
};

const checkpointRuleStyle: CSSProperties = {
  height: 1,
  background: 'var(--lk-border)',
  marginBottom: 8,
};
const checkpointSummaryStyle: CSSProperties = {
  cursor: 'pointer',
  display: 'flex',
  justifyContent: 'space-between',
  gap: 12,
  fontWeight: 650,
};
const checkpointMetaStyle: CSSProperties = {
  fontWeight: 400,
  color: 'var(--lk-fg-3)',
  textAlign: 'right',
};
const checkpointBodyStyle: CSSProperties = {
  marginTop: 8,
  padding: '10px 12px',
  borderLeft: '2px solid color-mix(in oklab, var(--lk-accent) 45%, var(--lk-border))',
  background: 'color-mix(in oklab, var(--lk-bg-2) 82%, transparent)',
};
const checkpointTextStyle: CSSProperties = {
  margin: 0,
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
  font: 'inherit',
  lineHeight: 1.5,
  color: 'var(--lk-fg)',
};
const checkpointWarningStyle: CSSProperties = {
  margin: '8px 0 0',
  color: 'var(--lk-warning)',
  lineHeight: 1.4,
};

export function shouldHideDuplicatePersistedAssistant(msg: ConversationResponse['messages'][number], streaming: ConversationStreamingState): boolean {
  if (messageContentToText(msg.content) !== streaming.text) return false;
  return streamingHasRenderableContent(streaming);
}

function streamingHasRenderableContent(streaming: ConversationStreamingState): boolean {
  if (streaming.text.trim().length > 0) return true;
  if (streaming.toolCalls.length > 0) return true;
  return streaming.parts.some((part) => {
    if (part.type === 'tool-call' || part.type === 'activity' || part.type === 'acp-user-prompt') return true;
    return part.text.trim().length > 0;
  });
}

export function resolveAgentMsgParts(msg: ConversationResponse['messages'][number]): AgentMsgPart[] | undefined {
  const fromStreamParts = msg.streamParts?.length ? hydrateAgentMsgPartsFromStreamParts(msg.streamParts) : undefined;
  if (fromStreamParts?.length) return fromStreamParts;

  const legacyParts = msg.parts?.map(toAgentMsgPart).filter(isMeaningfulAgentMsgPart) ?? [];
  return legacyParts.length > 0 ? legacyParts : undefined;
}

function isMeaningfulAgentMsgPart(part: AgentMsgPart): boolean {
  if (part.type === 'tool-call' || part.type === 'activity' || part.type === 'acp-user-prompt') return true;
  return part.text.trim().length > 0;
}

function hydrateAgentMsgPartsFromStreamParts(streamParts: NonNullable<ConversationResponse['messages'][number]['streamParts']>): AgentMsgPart[] | undefined {
  const parts: AgentMsgPart[] = [];
  const toolPartByKey = new Map<string, AgentMsgPart & { type: 'tool-call' }>();
  const toolInputBuffer = new Map<string, string>();
  const activityPartById = new Map<string, AgentMsgPart & { type: 'activity' }>();
  let currentReasoning: (AgentMsgPart & { type: 'reasoning' }) | null = null;
  let currentText: (AgentMsgPart & { type: 'text' }) | null = null;

  for (const raw of streamParts) {
    if (!raw || typeof raw !== 'object') continue;
    const part = raw as Record<string, unknown>;
    const type = typeof part.type === 'string' ? part.type : '';

    if (type === 'text-delta' || type === 'text') {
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

    if (type === 'context-compaction-started' || type === 'context-compaction-completed' || type === 'context-compaction-failed') {
      const id = textValue(part.activityId) ?? `context-compaction-${part.iteration ?? 1}`;
      const activity = {
        id,
        kind: 'context-compaction' as const,
        status: type === 'context-compaction-started' ? ('running' as const) : type === 'context-compaction-completed' ? ('done' as const) : ('error' as const),
        scope: part.scope === 'mid-generation' ? ('mid-generation' as const) : ('preflight' as const),
        iteration: typeof part.iteration === 'number' ? part.iteration : 1,
        estimatedInputTokens: typeof part.estimatedInputTokens === 'number' ? part.estimatedInputTokens : undefined,
        safeInputTokens: typeof part.safeInputTokens === 'number' ? part.safeInputTokens : undefined,
        summary: textValue(part.summary),
        fallbackUsed: part.fallbackUsed === true,
        error: textValue(part.error),
      };
      const existing = activityPartById.get(id);
      if (existing) existing.activity = activity;
      else {
        const next: AgentMsgPart & { type: 'activity' } = {
          type: 'activity',
          activity,
        };
        activityPartById.set(id, next);
        parts.push(next);
      }
      currentReasoning = null;
      currentText = null;
      continue;
    }

    if (type === 'acp-user-prompt' && typeof part.requestId === 'string' && Array.isArray(part.questions)) {
      parts.push({
        type: 'acp-user-prompt',
        prompt: {
          requestId: part.requestId,
          runId: '',
          toolCallId: textValue(part.toolCallId),
          title: textValue(part.title),
          method: part.method === 'elicitation/create' ? 'elicitation/create' : 'cursor/ask_question',
          questions: part.questions as Extract<AgentMsgPart, { type: 'acp-user-prompt' }>['prompt']['questions'],
          status: 'pending',
        },
      });
      currentReasoning = null;
      currentText = null;
      continue;
    }

    if (type === 'acp-user-prompt-resolved' && typeof part.requestId === 'string') {
      const prompt = parts.findLast((candidate) => candidate.type === 'acp-user-prompt' && candidate.prompt.requestId === part.requestId);
      if (
        prompt?.type === 'acp-user-prompt' &&
        (part.outcome === 'answered' || part.outcome === 'skipped' || part.outcome === 'cancelled' || part.outcome === 'declined')
      ) {
        prompt.resolved = {
          outcome: part.outcome,
          answers: Array.isArray(part.answers) ? (part.answers as NonNullable<typeof prompt.resolved>['answers']) : undefined,
        };
      }
      continue;
    }

    if (type === 'tool-input-delta') {
      const id = textValue(part.toolCallId) ?? textValue(part.id);
      const delta = typeof part.inputTextDelta === 'string' ? part.inputTextDelta : '';
      if (id && delta) toolInputBuffer.set(id, `${toolInputBuffer.get(id) ?? ''}${delta}`);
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
      const bufferedInput = id ? toolInputBuffer.get(id) : undefined;
      const toolCall: AgentMsgToolCall = existing?.toolCall ?? {
        id,
        name,
        input: stringifyPayload(part.input ?? part.args ?? part.rawInput ?? bufferedInput ?? ''),
        acpKind: typeof part.acpKind === 'string' ? part.acpKind : null,
      };

      toolCall.name = name;
      const observedAt = typeof part.occurredAt === 'string' && Number.isFinite(Date.parse(part.occurredAt)) ? part.occurredAt : undefined;
      if (type === 'tool-call') toolCall.startedAt ??= observedAt;
      else toolCall.completedAt = observedAt;
      if (bufferedInput) {
        toolCall.input = mergeToolCallInput(toolCall.input, bufferedInput);
      }
      if (part.input !== undefined || part.args !== undefined || part.rawInput !== undefined) {
        toolCall.input = mergeToolCallInput(toolCall.input, part.input ?? part.args ?? part.rawInput ?? '');
      }
      if (typeof part.acpKind === 'string') toolCall.acpKind = part.acpKind;
      if (type === 'tool-result' || type === 'tool-output-available') {
        toolCall.out = stringifyPayload(part.output ?? part.result ?? '');
        toolCall.status = inferToolOutputStatus(toolCall.out) ?? 'done';
      }
      if (type === 'tool-error' || type === 'tool-output-error' || type === 'tool-output-denied') {
        const fallback = type === 'tool-output-denied' ? uiText('chat.tool.output.was.denied.fdae10') : uiText('chat.tool.execution.failed.b01d67');
        const message = errorTextValue(part.error) ?? errorTextValue(part.errorText) ?? errorTextValue(part.output) ?? fallback;
        toolCall.out = stringifyPayload({ error: message });
        toolCall.status = type === 'tool-output-denied' ? 'denied' : 'error';
        toolCall.errorMessage = message;
      }

      if (existing) {
        existing.toolCall = toolCall;
      } else {
        const next: AgentMsgPart & { type: 'tool-call' } = {
          type: 'tool-call',
          toolCall,
        };
        toolPartByKey.set(key, next);
        parts.push(next);
      }
      currentReasoning = null;
      currentText = null;
    }
  }

  const meaningfulParts = parts.filter(isMeaningfulAgentMsgPart);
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
    return {
      type: 'tool-call',
      toolCall,
      agentName: part.agentName,
      stepName: part.stepName,
    };
  }
  if (part.type === 'reasoning') {
    return {
      type: 'reasoning',
      text: part.text,
      isActive: part.isActive,
      agentName: part.agentName,
      stepName: part.stepName,
    };
  }
  return {
    type: 'text',
    text: part.text,
    agentName: part.agentName,
    stepName: part.stepName,
  };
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
