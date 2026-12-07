import { type CSSProperties, Fragment, type ReactNode, useEffect, useMemo, useRef } from 'react';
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
import { ConversationMessageLabel } from '@/client/lilka/components/molecules/ConversationMessageLabel';
import { ConversationTransitionDivider } from '@/client/lilka/components/molecules/ConversationTransitionDivider';
import { messageContentToText } from '@/client/lilka/components/molecules/MessageContent';
import { UserMsg } from '@/client/lilka/components/molecules/UserMsg';
import { conversationReadabilityStyle, useConversationReadability } from '@/client/lilka/contexts/ConversationReadabilityContext';
import { CHAT_CONTENT_MAX_WIDTH } from '@/client/lilka/features/chat/chatLayout';
import { conversationTransitionAriaLabel, conversationTransitionLabel } from '@/client/lilka/features/chat/conversation-transition-label';
import { readHistoryScroll, saveHistoryScroll } from '@/client/lilka/hooks/history-window-position';
import { useAutoScroll } from '@/client/lilka/hooks/useAutoScroll';
import type { ConversationStreamingState } from '@/client/lilka/hooks/useConversationStream';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import { parseActionSurfaceActivity } from '@/client/lilka/utils/action-surface-activity';
import { parseCognitiveOperationActivity } from '@/client/lilka/utils/cognitive-operation-activity';
import { parseConversationMessage } from '@/client/lilka/utils/conversation-message';
import { extractStructuredToolErrorMessage, inferToolOutputStatus } from '@/client/lilka/utils/infer-tool-output-status';
import { mergeToolCallInput } from '@/client/lilka/utils/tool-payload';
import type { ConversationResponse } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import type { ConversationTransition } from '@/server/shared/types/conversation-transition.type';
import type { ConversationContextCheckpoint } from '@/server/shared/types/message-generation.type';
import { ConversationCheckpointHistory } from './ConversationCheckpointHistory';
import { JournalTranscriptDetails } from './JournalTranscriptDetails';
import { MessageDurableDetails } from './MessageDurableDetails';
import { MessageSelectableSegment, MessageSelectionLayer } from './MessageSelectionLayer';

export interface MessagesListProps {
  conversation: ConversationResponse;
  historyNavigation?: import('@/client/lilka/hooks/useConversationHistoryWindow').ConversationHistoryNavigation;
  /** Live streaming state from `useConversationStream`. `null` when idle. */
  streaming: ConversationStreamingState | null;
  /** Optional ordered list of step names for agencies (used by `AgencyFlowInline`). */
  agencySteps?: string[];
  onRespondToAcpUserPrompt?: (input: { outcome: AcpUserPromptOutcome; answers?: AcpUserPromptAnswer[] }) => void | Promise<void>;
  /** Edits a past user message: truncates everything after it and resends the edited text. */
  onEditUserMessage?: (messageId: string, newText: string) => void | Promise<void>;
}

const transitionStackStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  width: '100%',
};

/** Provider fallback is surfaced on the activity timeline; keep chat focused on messages. */
const HIDDEN_CHAT_TRANSITION_KINDS = new Set<ConversationTransition['kind']>(['provider-fallback']);

function PersistedTransitionDivider({ transition }: { transition: ConversationTransition }) {
  return (
    <ConversationTransitionDivider ariaLabel={conversationTransitionAriaLabel(transition)} info={transition.reason}>
      {conversationTransitionLabel(transition)}
    </ConversationTransitionDivider>
  );
}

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

export function messageRecordedDuration(message: ConversationResponse['messages'][number]): string | undefined {
  const start = message.generationStartedAt ?? message.firstPartAt;
  const end = message.completedAt ?? message.failedAt ?? message.cancelledAt;
  if (start && end) {
    const elapsed = new Date(end).getTime() - new Date(start).getTime();
    if (Number.isFinite(elapsed) && elapsed >= 0) return `${(elapsed / 1000).toFixed(1)}s`;
  }
  return typeof message.durationMs === 'number' && message.durationMs >= 0 ? `${(message.durationMs / 1000).toFixed(1)}s` : undefined;
}

export function semanticMessageContent(
  content: ConversationResponse['messages'][number]['content'],
  attachments: ConversationResponse['messages'][number]['attachments'] = [],
): ConversationResponse['messages'][number]['content'] {
  if (!attachments.length) return content;
  const parts = typeof content === 'string' ? (content.trim() ? [{ type: 'text' as const, text: content }] : []) : [...content];
  for (const attachment of attachments) {
    const path = typeof attachment.path === 'string' ? attachment.path : undefined;
    const duplicate = parts.some(
      (part) =>
        part.type !== 'text' &&
        (part.attachmentId === attachment.id ||
          (path ? part.path === path : part.name === attachment.name && (part.mimeType ?? part.mediaType) === attachment.mimeType)),
    );
    if (duplicate) continue;
    parts.push({
      type: attachment.mimeType.startsWith('image/') ? 'image' : 'file',
      attachmentId: attachment.id,
      name: attachment.name,
      mimeType: attachment.mimeType,
      size: attachment.size,
      path,
      ...(typeof attachment.dataUrl === 'string' ? { dataUrl: attachment.dataUrl } : {}),
    });
  }
  return parts;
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
export function MessagesList({ conversation, historyNavigation, streaming, agencySteps, onRespondToAcpUserPrompt, onEditUserMessage }: MessagesListProps) {
  const readability = conversationReadabilityStyle(useConversationReadability().preference);
  const streamingPartsCount = streaming?.parts.length ?? 0;
  const streamingAgencyStepsCount = streaming?.agencySteps.length ?? 0;
  const { containerRef, isUserAtTop, hasNewContent, scrollToBottom } = useAutoScroll(
    [streaming?.text, streaming?.toolCalls.length, streamingPartsCount, streamingAgencyStepsCount, conversation.messages.length],
    conversation.id,
  );

  useEffect(() => {
    const node = containerRef.current;
    const key = historyNavigation?.pageKey;
    if (!node || !key || historyNavigation?.isLoading) return;
    const previous = readHistoryScroll(key);
    if (previous !== undefined) node.scrollTop = previous;
    const save = () => saveHistoryScroll(key, node.scrollTop);
    node.addEventListener('scroll', save, { passive: true });
    return () => {
      node.removeEventListener('scroll', save);
    };
  }, [historyNavigation?.pageKey, historyNavigation?.isLoading, containerRef]);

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
  const segmentWrapperByMessageId = useMemo(() => {
    const map = new Map<string, ResponseCommentWrapper>();
    for (const msg of conversation.messages) {
      if (msg.role !== 'assistant') continue;
      map.set(msg.id, ({ source, children, segmentKey }) => (
        <MessageSelectableSegment segmentKey={segmentKey} source={source}>
          {children}
        </MessageSelectableSegment>
      ));
    }
    return map;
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
  const transitionsByAnchor = useMemo(() => {
    const grouped = new Map<string, ConversationTransition[]>();
    for (const transition of conversation.transitions ?? []) {
      if (HIDDEN_CHAT_TRANSITION_KINDS.has(transition.kind)) continue;
      const anchor = transition.afterMessageId ?? '__start__';
      const existing = grouped.get(anchor) ?? [];
      existing.push(transition);
      grouped.set(anchor, existing);
    }
    return grouped;
  }, [conversation.transitions]);

  const renderTransitionsAfter = (anchorMessageId: string | null) => {
    const key = anchorMessageId ?? '__start__';
    const transitions = transitionsByAnchor.get(key) ?? [];
    if (transitions.length === 0) return null;
    return (
      <div style={transitionStackStyle}>
        {transitions.map((transition) => (
          <PersistedTransitionDivider key={transition.id} transition={transition} />
        ))}
      </div>
    );
  };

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
          <ConversationCheckpointHistory id={conversation.id} />
          {historyNavigation && (
            <nav aria-label={uiText('chat.history.navigation')} style={{ display: 'flex', gap: 12 }}>
              <input
                aria-label={uiText('chat.history.search')}
                maxLength={200}
                value={historyNavigation.search}
                onChange={(event) => historyNavigation.setSearch(event.target.value)}
              />
              <button type="button" disabled={!historyNavigation.older || historyNavigation.isLoading} onClick={() => historyNavigation.older?.()}>
                {uiText('chat.history.older')}
              </button>
              <button type="button" disabled={!historyNavigation.newer || historyNavigation.isLoading} onClick={() => historyNavigation.newer?.()}>
                {uiText('chat.history.newer')}
              </button>
            </nav>
          )}
          {showAgencyFlow && (
            <AgencyFlowInline
              agencyName={conversation.targetName ?? uiText('components.agency.0a20ba')}
              agents={liveAgencySteps}
              activeIdx={streaming ? activeIdx : Math.min(assistantCount - 1, liveAgencySteps.length)}
            />
          )}

          {renderTransitionsAfter(null)}

          {conversation.messages.map((msg, i) => {
            const checkpointEvents = checkpointsByAnchor.get(msg.id) ?? [];
            const degradedEvents = degradedBeforeMessage.get(msg.id) ?? [];
            let messageNode: ReactNode = null;
            if (msg.role === 'user') {
              const goalContinuation = Boolean((msg.providerMetadata as { goalContinuation?: unknown } | null | undefined)?.goalContinuation);
              if (goalContinuation) {
                messageNode = (
                  // biome-ignore lint/suspicious/noArrayIndexKey: persisted messages are append-only, indexed rendering is stable
                  <div key={`u-${i}`} style={{ padding: '2px 16px', fontSize: 11, color: 'var(--lk-fg-3)' }}>
                    ↻ {uiText('goal.continuation')}
                  </div>
                );
              } else {
                const correspondence = parseConversationMessage(msg.providerMetadata?.conversationMessage);
                const visibleContent = semanticMessageContent(msg.content, msg.attachments);
                const hasVisibleBody = typeof visibleContent === 'string' ? visibleContent.trim().length > 0 : visibleContent.length > 0;
                const editableText = typeof visibleContent === 'string' ? visibleContent : messageContentToText(msg.content);
                messageNode = (
                  // biome-ignore lint/suspicious/noArrayIndexKey: persisted messages are append-only, indexed rendering is stable
                  <div key={`u-${i}`} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {correspondence && (
                      <div style={{ alignSelf: 'flex-end', fontSize: 12, color: 'var(--lk-fg-2)' }}>
                        <ConversationMessageLabel
                          direction="incoming"
                          conversationId={correspondence.sourceConversationId}
                          title={correspondence.sourceConversationTitle}
                          projectId={conversation.projectId}
                        />
                      </div>
                    )}
                    {hasVisibleBody && (
                      <UserMsg
                        text={visibleContent}
                        authorName={msg.authorName ?? null}
                        createdAt={msg.createdAt}
                        editableText={editableText}
                        onEdit={onEditUserMessage ? (next) => onEditUserMessage(msg.id, next) : undefined}
                      />
                    )}
                  </div>
                );
              }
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
                messageNode = (
                  // biome-ignore lint/suspicious/noArrayIndexKey: persisted messages are append-only, indexed rendering is stable
                  <div key={`a-${i}`} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <MessageSelectionLayer
                      conversationId={conversation.id}
                      parentConversationId={conversation.parentConversationId ?? conversation.id}
                      messageId={msg.id}
                      disabled={Boolean(streaming && i === lastAssistantIndex)}
                    >
                      <MessageCommentContext.Provider value={streaming && i === lastAssistantIndex ? null : (segmentWrapperByMessageId.get(msg.id) ?? null)}>
                        <AgentMsg
                          executionKey={`${conversation.projectId ?? 'global'}:${conversation.id}:${msg.generationRunId ?? msg.id}`}
                          executionStatus={
                            msg.lifecycleStatus === 'failed'
                              ? 'error'
                              : msg.lifecycleStatus === 'accepted'
                                ? 'pending'
                                : msg.lifecycleStatus === 'generating'
                                  ? 'running'
                                  : msg.lifecycleStatus
                          }
                          agentName={messageAgent.name}
                          agentColor={messageAgent.color}
                          agentAvatar={messageAgent.avatar}
                          body={msg.content}
                          tools={tools}
                          parts={parts}
                          handoff={msg.handoff}
                          activitySummary={typeof msg.providerMetadata?.activitySummary === 'string' ? msg.providerMetadata.activitySummary : null}
                          usage={msg.usage as AgentMsgProps['usage']}
                          generationMetrics={msg.providerMetadata?.lilkaGenerationMetrics}
                          duration={messageRecordedDuration(msg)}
                          groupByAgent={conversation.kind === 'agency'}
                          hideIdentity={conversation.kind !== 'agency'}
                          conversationId={conversation.id}
                          projectId={conversation.projectId}
                          agentId={conversation.targetId ?? undefined}
                        />
                      </MessageCommentContext.Provider>
                    </MessageSelectionLayer>
                  </div>
                );
              }
            }
            const transitionsAfter = renderTransitionsAfter(msg.id);
            if (!messageNode && checkpointEvents.length === 0 && degradedEvents.length === 0 && !transitionsAfter) return null;
            return (
              <Fragment key={msg.id}>
                {degradedEvents.map((checkpoint) => (
                  <ContextCheckpointDivider key={checkpoint.id} checkpoint={checkpoint} degraded />
                ))}
                {messageNode}
                <JournalTranscriptDetails ownerId={conversation.id} messageId={msg.id} parts={msg.streamParts} />
                {'presentation' in msg && Boolean(msg.presentation) && (
                  <MessageDurableDetails
                    conversationId={conversation.id}
                    messageId={msg.id}
                    originalBytes={(msg.presentation as { originalBytes: number }).originalBytes}
                  />
                )}
                {checkpointEvents.map((checkpoint) => (
                  <ContextCheckpointDivider key={checkpoint.id} checkpoint={checkpoint} />
                ))}
                {transitionsAfter}
              </Fragment>
            );
          })}

          {trailingDegradedCheckpoints.map((checkpoint) => (
            <ContextCheckpointDivider key={checkpoint.id} checkpoint={checkpoint} degraded />
          ))}

          {streaming?.recoveringFromJournal && <p role="status">{uiText('chat.history.loading')}</p>}
          {streaming && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <AgentMsg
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
                conversationId={conversation.id}
                projectId={conversation.projectId}
                agentId={conversation.targetId ?? undefined}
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
        <button
          type="button"
          className="lk-conversation-reading__end"
          onClick={scrollToBottom}
          aria-label={hasNewContent ? uiText('chat.new.messages.jump.to.bottom.18069d') : uiText('chat.jump.to.bottom.4f4ae8')}
          title={hasNewContent ? uiText('chat.new.messages.jump.to.bottom.18069d') : uiText('chat.jump.to.bottom.4f4ae8')}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 5v14" />
            <path d="m19 12-7 7-7-7" />
          </svg>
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
    if (part.type === 'tool-call' || part.type === 'activity' || part.type === 'acp-user-prompt' || part.type === 'a2ui') return true;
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
  if (part.type === 'tool-call' || part.type === 'activity' || part.type === 'acp-user-prompt' || part.type === 'a2ui') return true;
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

    if (type === 'cognitive-operation' || type === 'action-surface') {
      const activity = type === 'action-surface' ? parseActionSurfaceActivity(part) : parseCognitiveOperationActivity(part);
      if (!activity || activityPartById.has(activity.id)) continue;
      const next: AgentMsgPart & { type: 'activity' } = { type: 'activity', activity };
      activityPartById.set(activity.id, next);
      parts.push(next);
      currentText = null;
      currentReasoning = null;
      continue;
    }

    if (type === 'a2ui-message' && part.message && typeof part.message === 'object') {
      const message = part.message as Record<string, unknown>;
      const last = parts.at(-1);
      if (last?.type === 'a2ui') {
        last.messages.push(message);
      } else {
        parts.push({ type: 'a2ui', messages: [message], errors: [] });
      }
      currentText = null;
      currentReasoning = null;
      continue;
    }

    if (type === 'a2ui-error') {
      const code = typeof part.code === 'string' ? part.code : 'a2ui_error';
      const last = parts.at(-1);
      if (last?.type === 'a2ui') {
        last.errors = [...(last.errors ?? []), code];
      } else {
        parts.push({ type: 'a2ui', messages: [], errors: [code] });
      }
      continue;
    }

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
      if (part.inputReplaced === true && id) toolInputBuffer.delete(id);
      if (bufferedInput && part.inputReplaced !== true) {
        toolCall.input = mergeToolCallInput(toolCall.input, bufferedInput);
      }
      if (part.input !== undefined || part.args !== undefined || part.rawInput !== undefined) {
        const input = part.input ?? part.args ?? part.rawInput ?? '';
        toolCall.input = part.inputReplaced === true ? stringifyPayload(input) : mergeToolCallInput(toolCall.input, input);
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
