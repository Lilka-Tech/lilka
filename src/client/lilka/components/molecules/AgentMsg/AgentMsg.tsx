import {
  type CSSProperties,
  createContext,
  type KeyboardEvent,
  type MouseEvent,
  memo,
  type PointerEvent,
  type ReactNode,
  useContext,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { Components } from 'react-markdown';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { AcpUserPromptCard } from '@/client/lilka/components/molecules/AcpUserPromptCard/index';
import { ActionSurfaceDetails } from '@/client/lilka/components/molecules/ActionSurfaceDetails';
import { CognitiveOperationDetails, cognitiveEventPresentation } from '@/client/lilka/components/molecules/CognitiveOperationDetails';
import { ConversationMessageLabel } from '@/client/lilka/components/molecules/ConversationMessageLabel';
import { usePresentationDisclosure } from '@/client/lilka/contexts/ConversationPresentationContext';
import { ConversationProgressContext } from '@/client/lilka/contexts/ConversationProgressContext';
import { conversationReadabilityStyle, useConversationReadability } from '@/client/lilka/contexts/ConversationReadabilityContext';
import { A2uiPartHost } from '@/client/lilka/features/chat/components/A2uiPart/A2uiPartHost';
import { t as uiText } from '@/client/lilka/i18n';
import type { CognitiveOperationActivity } from '@/client/lilka/utils/cognitive-operation-activity';
import { conversationMessageIdentity, sentConversationMessages } from '@/client/lilka/utils/conversation-message';
import type { ConversationProgress } from '@/client/lilka/utils/conversation-progress';
import { collectPresentationSecrets, formatProtectedToolPayload, redactPresentationText } from '@/shared/helpers/presentation-redaction.helper';
import { extractStructuredToolErrorMessage } from '../../../utils/infer-tool-output-status';
import { stripInlineReasoningTags } from '../../../utils/reasoningText';
import { Chip } from '../../atoms/Chip';
import { Icon } from '../../atoms/Icon';
import { messageContentToText, type RenderableMessageContent } from '../MessageContent';
import { StreamingIndicator, type StreamingPhase } from '../StreamingIndicator';
import { resolveStreamingStatusPhrases } from '../StreamingIndicator/streaming-status-phrases';
import { type AgentMsgPart, type AgentMsgToolCall, buildMarkdownComponents } from './AgentMsg.helpers';
import { CodeModeHtmlPreview, parseHtmlRenderMarker } from './CodeModeHtmlPreview';
import {
  coalesceActionSurfaceText,
  ExecutionDisclosureContext,
  ExecutionDisclosureDefaultContext,
  ExecutionDisclosureKeysContext,
  ExecutionPresentation,
  partDisclosureId,
  segmentExecutionParts,
  ToolPresentationSecretsContext,
  useExecutionDisclosure,
} from './ExecutionPresentation';
import { GenerationMetricsView } from './GenerationMetricsView';
import { OperationalResultView, parseOperationalResult } from './OperationalResultView';
import { streamingMarkdownBlocks } from './streaming-markdown-blocks';
import { ToolPayloadInspector } from './ToolPayloadInspector';
import { ToolInputPresentationCache } from './tool-input-presentation-cache';

export type { AgentMsgPart, AgentMsgToolCall } from './AgentMsg.helpers';

/**
 * Lets a host feature (features/chat) inject a "comment on this response" wrapper
 * around a rendered agent response without AgentMsg importing feature code
 * (forbidden by the atoms/molecules layering rule). The feature provides a render
 * function that wraps the response body given its markdown source; when null,
 * commenting is disabled (e.g. streaming responses or non-conversation contexts).
 */
export type ResponseCommentWrapper = (args: { source: string; children: ReactNode; segmentKey?: string }) => ReactNode;
export const MessageCommentContext = createContext<ResponseCommentWrapper | null>(null);

/** Registers a selectable segment inside the message-level selection layer. */
function CommentSelectableContent({
  source,
  segmentKey,
  enabled = true,
  children,
}: {
  source: string;
  segmentKey?: string;
  enabled?: boolean;
  children: ReactNode;
}) {
  const segmentWrapper = useContext(MessageCommentContext);
  if (!segmentWrapper || !enabled || !source.trim()) return children;
  return <>{segmentWrapper({ source, children, segmentKey })}</>;
}
/** Persisted AI activity summary for the current message, shown in the Activity header (agent mode). */
export const ActivitySummaryContext = createContext<string | null>(null);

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
  /** Persisted AI-generated summary of the activity block, shown in the Activity header. */
  activitySummary?: string | null;
  /** Footer monospace metrics. */
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
    cachedInputTokens?: number;
    reasoningTokens?: number;
    costUsd?: number;
    costStatus?: 'local' | 'calculated' | 'unavailable';
    contextWindow?: number;
    effectiveContextWindow?: number;
  } | null;
  duration?: string;
  generationMetrics?: unknown;
  executionKey?: string;
  executionStatus?: 'pending' | 'running' | 'completed' | 'error' | 'cancelled';
  executionError?: string | null;
  /** Reduces font size — used inside multi-column grids. */
  compact?: boolean;
  /** Groups ordered parts by agent name for agency conversations. */
  groupByAgent?: boolean;
  /** Hides avatar and agent name header — used when agent identity is irrelevant. */
  hideIdentity?: boolean;
  /** Shows a single activity indicator below partial content while the stream is active. */
  isStreaming?: boolean;
  /** When true, the stream is paused waiting for an ACP user prompt answer. */
  awaitingUserPrompt?: boolean;
  awaitingToolCallId?: string;
  progress?: ConversationProgress;
  conversationId?: string;
  projectId?: string | null;
  agentId?: string;
  onA2uiUserMessage?: (text: string) => void;
}

/**
 * AgentMsg — agent reply bubble: avatar + name + tool calls toggle + markdown
 * body + handoff banner + operational footer metrics.
 * Mirrors mock `AgentMsg` (chat-mode.jsx:186-239) but renders markdown via
 * `react-markdown` (the mock used inline regex string replacement, which is
 * unsafe and not flexible enough for full GFM support).
 */
export const AgentMsg = memo(function AgentMsg({
  agentName,
  agentColor,
  agentAvatar,
  body,
  tools = [],
  parts,
  handoff,
  activitySummary,
  usage,
  duration,
  generationMetrics,
  executionKey,
  executionStatus: _executionStatus,
  executionError,
  compact = false,
  groupByAgent = false,
  hideIdentity = false,
  isStreaming = false,
  awaitingUserPrompt = false,
  awaitingToolCallId,
  progress,
  conversationId,
  projectId,
  agentId,
  onA2uiUserMessage,
}: AgentMsgProps) {
  const readability = conversationReadabilityStyle(useConversationReadability().preference);
  const markdownComponents = useMemo(() => buildMarkdownComponents(compact), [compact]);
  const displayBody = stripInlineReasoningTags(messageContentToText(body));
  const renderParts = useMemo(() => {
    const result = buildRenderParts(parts, displayBody, tools);
    const awaiting = new Set(
      result.flatMap((part) =>
        part.type === 'acp-user-prompt' && !part.resolved && (part.prompt.status === 'pending' || part.prompt.status === 'submitting') && part.prompt.toolCallId
          ? [part.prompt.toolCallId]
          : [],
      ),
    );
    if (awaitingUserPrompt && awaitingToolCallId) awaiting.add(awaitingToolCallId);
    return result.map((part) =>
      part.type === 'tool-call' && part.toolCall.id && awaiting.has(part.toolCall.id)
        ? {
            ...part,
            toolCall: { ...part.toolCall, awaitingConfirmation: true },
          }
        : part,
    );
  }, [parts, displayBody, tools, awaitingUserPrompt, awaitingToolCallId]);
  const displayAgentName = agentName.trim() || uiText('components.agent.354b2d');
  const responseText = displayBody || renderParts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('');
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  const copyResponse = async () => {
    setCopyFailed(false);
    try {
      await navigator.clipboard.writeText(responseText);
      setCopiedText(responseText);
    } catch {
      setCopyFailed(true);
    }
  };

  const toolPresentationCache = useRef(new ToolInputPresentationCache()).current;
  const toolPresentationKeys = new Set<string>();
  const presentationSecrets = [
    ...new Set(
      renderParts.flatMap((part, index) => {
        if (part.type !== 'tool-call') return [];
        const key = part.toolCall.id ?? `${part.toolCall.name}:${index}`;
        toolPresentationKeys.add(key);
        return toolPresentationCache.read(key, part.toolCall.input);
      }),
    ),
  ].sort((a, b) => b.length - a.length);
  toolPresentationCache.retain(toolPresentationKeys);
  const disclosureKeys = useMemo(
    () => (executionKey ? new Map(renderParts.map((part, index) => [part, `${executionKey}:${partDisclosureId(part, index)}`])) : undefined),
    [executionKey, renderParts],
  );
  const renderPresentedParts = (selected: AgentMsgPart[], streaming: boolean, activityDisclosureKey?: string) =>
    groupByAgent && selected.some((part) => getPartAgentName(part)) ? (
      <ActivitySummaryContext.Provider value={activitySummary ?? null}>
        <AgentPartGroups
          parts={selected}
          compact={compact}
          markdownComponents={markdownComponents}
          isStreaming={streaming}
          awaitingUserPrompt={awaitingUserPrompt}
          tools={tools}
          activityDisclosureKey={activityDisclosureKey}
        />
      </ActivitySummaryContext.Provider>
    ) : (
      <ActivitySummaryContext.Provider value={activitySummary ?? null}>
        <OrderedParts
          parts={selected}
          compact={compact}
          markdownComponents={markdownComponents}
          isStreaming={streaming}
          conversationId={conversationId}
          agentId={agentId}
          onA2uiUserMessage={onA2uiUserMessage}
          awaitingUserPrompt={awaitingUserPrompt}
          tools={tools}
          activityDisclosureKey={activityDisclosureKey}
        />
      </ActivitySummaryContext.Provider>
    );
  const sentMessageKeys = new Set<string>();
  const sentMessages = renderParts.flatMap((part, index) => {
    if (part.type !== 'tool-call') return [];
    return sentConversationMessages(part.toolCall).flatMap((message) => {
      const key = JSON.stringify([part.toolCall.id ?? index, conversationMessageIdentity(message)]);
      if (sentMessageKeys.has(key)) return [];
      sentMessageKeys.add(key);
      return [{ ...message, key }];
    });
  });
  const content = (
    <>
      {sentMessages.map((message) => (
        <div
          key={message.key}
          style={{ marginBottom: 8, padding: '8px 12px', border: '1px solid var(--lk-border)', borderRadius: 8, overflowWrap: 'anywhere' }}
        >
          <div style={{ fontSize: 12, color: 'var(--lk-fg-2)' }}>
            <ConversationMessageLabel
              direction="outgoing"
              conversationId={message.targetConversationId}
              title={message.targetConversationTitle}
              projectId={projectId}
            />
          </div>
          <div style={{ whiteSpace: 'pre-wrap' }}>{message.message}</div>
          {message.deliveryReceipt && (
            <div
              style={{ marginTop: 6, fontSize: 12, color: 'var(--lk-fg-2)' }}
              data-testid="subagent-delivery-receipt"
              data-execution-status={message.deliveryReceipt.executionStatus}
            >
              <div>
                {uiText('chat.delivery.received')} · {uiText(`chat.delivery.${message.deliveryReceipt.executionStatus}`)}
              </div>
              {message.deliveryReceipt.text && <div style={{ whiteSpace: 'pre-wrap', marginTop: 4 }}>{message.deliveryReceipt.text}</div>}
              {message.deliveryReceipt.error && (
                <div role="status" style={{ whiteSpace: 'pre-wrap', marginTop: 4, color: 'var(--lk-err)' }}>
                  {message.deliveryReceipt.error}
                </div>
              )}
            </div>
          )}
        </div>
      ))}
      <ConversationProgressContext.Provider value={progress}>
        <ToolPresentationSecretsContext.Provider value={presentationSecrets}>
          <ExecutionDisclosureKeysContext.Provider value={disclosureKeys}>
            <ExecutionPresentation
              error={executionError}
              parts={renderParts}
              streaming={isStreaming}
              renderParts={(selected, streaming) => renderPresentedParts(selected, streaming, executionKey ? `${executionKey}:activity` : undefined)}
            />
          </ExecutionDisclosureKeysContext.Provider>
        </ToolPresentationSecretsContext.Provider>
      </ConversationProgressContext.Provider>

      {handoff && (
        <div
          style={{
            marginTop: 8,
            maxWidth: '100%',
            padding: '4px 8px',
            background: 'var(--lk-accent-soft)',
            color: 'var(--lk-accent)',
            borderRadius: 5,
            fontSize: 11,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            overflowWrap: 'anywhere',
          }}
        >
          <Icon name="Split" size="sm" />
          <span style={{ minWidth: 0 }} dir="auto">
            {handoff}
          </span>
        </div>
      )}

      <GenerationMetricsView outputText={displayBody} telemetry={generationMetrics} usage={usage} duration={duration} streaming={isStreaming} />
      {responseText.trim() && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
          <button
            className="lk-agent-response-copy"
            type="button"
            aria-label={copiedText === responseText ? uiText('chat.response.copied') : uiText('chat.copy.response')}
            title={copiedText === responseText ? uiText('chat.response.copied') : uiText('chat.copy.response')}
            onClick={() => void copyResponse()}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 4,
              borderRadius: 6,
              border: 0,
              background: 'none',
              color: 'var(--lk-fg-2)',
              cursor: 'pointer',
            }}
          >
            <Icon name="Copy" size="sm" />
          </button>
          {copyFailed && (
            <span role="status" style={{ fontSize: 12, color: 'var(--lk-fg-2)' }}>
              {uiText('chat.response.copy.failed')}
            </span>
          )}
        </div>
      )}
    </>
  );

  if (hideIdentity) {
    return (
      <article
        className="lk-agent-response"
        aria-label={uiText('components.assistant.response.bb6c47')}
        style={{ ...readability, minWidth: 0, maxWidth: '100%' }}
      >
        <div style={{ minWidth: 0, maxWidth: '100%' }}>{content}</div>
      </article>
    );
  }

  return (
    <article
      className="lk-agent-response"
      aria-label={uiText('components.response.from.ba1989', {
        value0: displayAgentName,
      })}
      style={{
        ...readability,
        display: 'flex',
        gap: 12,
        minWidth: 0,
        maxWidth: '100%',
      }}
    >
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
        aria-hidden="true"
        title={displayAgentName}
      >
        {agentAvatar}
      </div>

      <div style={{ flex: 1, minWidth: 0, maxWidth: '100%' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            marginBottom: 4,
            minWidth: 0,
          }}
        >
          <span
            style={{
              minWidth: 0,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              fontWeight: 600,
              fontSize: 12.5,
            }}
            title={displayAgentName}
            dir="auto"
          >
            {displayAgentName}
          </span>
          <Chip style={{ fontSize: 10, height: 16, flexShrink: 0 }}>{uiText('components.agent.168fed')}</Chip>
        </div>
        {content}
      </div>
    </article>
  );
});

function buildRenderParts(parts: AgentMsgPart[] | undefined, displayBody: string, tools: AgentMsgToolCall[]): AgentMsgPart[] {
  const meaningfulParts = parts
    ? coalesceActionSurfaceText(parts).filter((part) => {
        if (part.type === 'tool-call' || part.type === 'activity' || part.type === 'acp-user-prompt' || part.type === 'a2ui') return true;
        return part.text.trim().length > 0;
      })
    : undefined;
  if (meaningfulParts?.length) return meaningfulParts;
  const result: AgentMsgPart[] = [];
  if (displayBody.trim()) result.push({ type: 'text', text: displayBody });
  for (const toolCall of tools) {
    result.push({ type: 'tool-call', toolCall });
  }
  return result;
}

function deriveStreamingPhase(parts: AgentMsgPart[], tools: AgentMsgToolCall[], awaitingUserPrompt = false): { phase: StreamingPhase; toolName?: string } {
  if (awaitingUserPrompt) return { phase: 'awaiting-user' };
  const activeCompaction = parts.findLast(
    (part) => part.type === 'activity' && part.activity.kind === 'context-compaction' && part.activity.status === 'running',
  );
  if (activeCompaction) return { phase: 'compacting' };
  const lastTool = tools[tools.length - 1];
  if (lastTool && !lastTool.out && lastTool.status !== 'done' && lastTool.status !== 'error') {
    return { phase: 'tool-calling', toolName: lastTool.name };
  }
  const hasActiveReasoning = parts.some((p) => p.type === 'reasoning' && p.isActive);
  const hasText = parts.some((p) => p.type === 'text' && p.text.trim().length > 0);
  if (hasActiveReasoning && !hasText) return { phase: 'reasoning' };
  if (hasText) return { phase: 'generating' };
  return { phase: 'connecting' };
}

function OrderedParts({
  parts,
  compact,
  markdownComponents,
  isStreaming,
  awaitingUserPrompt = false,
  tools,
  activityDisclosureKey,
  conversationId,
  agentId,
  onA2uiUserMessage,
}: {
  parts: AgentMsgPart[];
  compact: boolean;
  markdownComponents: Components;
  isStreaming: boolean;
  awaitingUserPrompt?: boolean;
  tools?: AgentMsgToolCall[];
  activityDisclosureKey?: string;
  conversationId?: string;
  agentId?: string;
  onA2uiUserMessage?: (text: string) => void;
}) {
  const disclosureKeys = useContext(ExecutionDisclosureKeysContext);
  const inheritedDisclosureKey = useContext(ExecutionDisclosureContext);
  const segments = segmentExecutionParts(parts);
  const activitySegmentCount = segments.filter((segment) => segment.kind === 'activity').length;
  let activitySegmentIndex = 0;
  const { phase, toolName } = deriveStreamingPhase(disclosureKeys ? [...disclosureKeys.keys()] : parts, tools ?? [], awaitingUserPrompt);
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--lk-chat-activity-gap, 8px)',
        minWidth: 0,
      }}
    >
      {segments.map((segment) => {
        if (segment.kind === 'activity') {
          const summaryIndex = activitySegmentIndex;
          activitySegmentIndex += 1;
          const segmentDisclosureKey = activityDisclosureKey ? `${activityDisclosureKey}:${segment.startIndex}` : undefined;
          return (
            <ExecutionDisclosureContext.Provider key={`activity-${segment.startIndex}`} value={segmentDisclosureKey}>
              <ExecutionDisclosureDefaultContext.Provider value={false}>
                <ExecutionActivityDropdown
                  parts={segment.parts}
                  compact={compact}
                  markdownComponents={markdownComponents}
                  isStreaming={isStreaming}
                  summaryIndex={summaryIndex}
                  useGeneratedSummary={activitySegmentCount === 1}
                />
              </ExecutionDisclosureDefaultContext.Provider>
            </ExecutionDisclosureContext.Provider>
          );
        }
        const part = segment.part;
        const partKey = partDisclosureId(part, segment.index);
        return (
          <ExecutionDisclosureContext.Provider
            key={partKey}
            value={disclosureKeys?.get(part) ?? (inheritedDisclosureKey ? `${inheritedDisclosureKey}:${partKey}` : undefined)}
          >
            <PartView
              part={part}
              segmentKey={partKey}
              compact={compact}
              markdownComponents={markdownComponents}
              isStreaming={isStreaming && segment.index === parts.length - 1 && part.type === 'text'}
              conversationId={conversationId}
              agentId={agentId}
              onA2uiUserMessage={onA2uiUserMessage}
            />
          </ExecutionDisclosureContext.Provider>
        );
      })}
      {isStreaming && <StreamingIndicator phase={phase} toolName={toolName} />}
    </div>
  );
}

function AgentPartGroups({
  parts,
  compact,
  markdownComponents,
  isStreaming,
  awaitingUserPrompt = false,
  tools,
  activityDisclosureKey,
}: {
  parts: AgentMsgPart[];
  compact: boolean;
  markdownComponents: Components;
  isStreaming: boolean;
  awaitingUserPrompt?: boolean;
  tools?: AgentMsgToolCall[];
  activityDisclosureKey?: string;
}) {
  const groups = groupPartsByAgent(parts);
  const { phase, toolName } = deriveStreamingPhase(parts, tools ?? [], awaitingUserPrompt);
  return (
    <div
      style={{
        overflowX: groups.length > 1 ? 'auto' : 'visible',
        paddingBottom: groups.length > 1 ? 4 : 0,
        maxWidth: '100%',
        touchAction: groups.length > 1 ? 'pan-x' : undefined,
      }}
    >
      <div
        style={{
          display: 'flex',
          gap: 10,
          width: 'max-content',
          maxWidth: groups.length === 1 ? '100%' : undefined,
        }}
      >
        {groups.map((group) => (
          <div
            key={group.name}
            style={{
              flex: groups.length === 1 ? '1 1 auto' : '0 0 min(540px, 82vw)',
              minWidth: groups.length === 1 ? 0 : 320,
              maxWidth: groups.length === 1 ? '100%' : 540,
              border: '1px solid var(--lk-border)',
              borderRadius: 8,
              padding: 10,
              background: 'var(--lk-bg-2)',
            }}
          >
            <div
              style={{
                fontSize: 11,
                fontWeight: 600,
                color: 'var(--lk-fg-2)',
                marginBottom: 8,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={group.name}
              dir="auto"
            >
              {group.name}
            </div>
            <OrderedParts
              parts={group.parts}
              compact={compact}
              markdownComponents={markdownComponents}
              isStreaming={false}
              activityDisclosureKey={activityDisclosureKey ? `${activityDisclosureKey}:${group.name}` : undefined}
            />
          </div>
        ))}
      </div>
      {isStreaming && <StreamingIndicator phase={phase} toolName={toolName} />}
    </div>
  );
}

function ExecutionActivityDropdown({
  parts,
  compact,
  markdownComponents,
  isStreaming,
  summaryIndex,
  useGeneratedSummary,
}: {
  parts: AgentMsgPart[];
  compact: boolean;
  markdownComponents: Components;
  isStreaming: boolean;
  summaryIndex: number;
  useGeneratedSummary: boolean;
}) {
  const detailsId = useId();
  const [open, setOpen] = useExecutionDisclosure(false);
  const [hovered, setHovered] = useState(false);
  // The key this activity dropdown was given; child parts get their own derived
  // keys so each tool/reasoning toggles independently (not with the whole group).
  const activityKey = useContext(ExecutionDisclosureContext);
  // The header always shows a short activity summary — never a phase phrase, so a
  // raw tool name/command can never leak into it. Source: the persisted AI
  // summary (agent mode, when available), otherwise the configured "activity
  // summary" preset (or its default).
  const summaryPresets = resolveStreamingStatusPhrases('generating', undefined);
  const persistedSummary = useContext(ActivitySummaryContext);
  // A generated summary describes the whole assistant message, not an individual
  // activity segment. Reusing it for every segment creates identical dropdowns,
  // so only use it when the message has a single activity block. For split
  // activity, rotate through the configured phrases in chronological order.
  const configuredSummary = summaryPresets[summaryIndex % Math.max(summaryPresets.length, 1)];
  // Cognitive audit events alone do not prove code exploration or tool effects.
  // Keep the fallback label neutral instead of claiming work that never ran.
  const cognitiveOnly =
    parts.some((part) => part.type === 'activity' && part.activity.kind === 'cognitive-operation') && !parts.some((part) => part.type === 'tool-call');
  const fallbackSummary = !isStreaming || cognitiveOnly ? uiText('components.activity.c1076f') : configuredSummary;
  const phrase = ((useGeneratedSummary ? persistedSummary?.trim() : '') || fallbackSummary) ?? uiText('components.activity.c1076f');
  return (
    <div style={{ minWidth: 0 }}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        style={{
          // Plain, box-less trigger that reads like a caption in the text flow —
          // no background or border. Only the text color lifts slightly on hover.
          backdropFilter: 'none',
          WebkitBackdropFilter: 'none',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 5,
          maxWidth: '100%',
          border: 0,
          background: 'transparent',
          color: hovered || open ? 'var(--lk-fg-2)' : 'var(--lk-fg-3)',
          padding: 0,
          textAlign: 'left',
          cursor: 'pointer',
          fontFamily: 'var(--lk-ff)',
          fontSize: 12,
          fontWeight: 500,
          transition: 'color 0.12s',
        }}
        aria-expanded={open}
        aria-controls={detailsId}
        aria-label={uiText('components.execution.activity.dropdown.a7e2c1', {
          value0: open ? uiText('components.hide.4f5841') : uiText('components.show.906dc6'),
        })}
      >
        <span
          style={{
            flex: '0 1 auto',
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {phrase}
        </span>
        <Icon
          name="Chev"
          size="sm"
          style={{
            ...toolCallChevronStyle(open),
            flexShrink: 0,
            pointerEvents: 'none',
          }}
        />
      </button>
      {open && (
        // biome-ignore lint/a11y/noStaticElementInteractions: panel only stops bubbling to the message selection layer
        // biome-ignore lint/a11y/useKeyWithClickEvents: no keyboard action on this non-focusable panel
        <div
          id={detailsId}
          data-activity-dropdown-content=""
          style={{
            marginTop: 7,
            paddingLeft: 2,
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--lk-chat-activity-gap, 8px)',
            minWidth: 0,
          }}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
        >
          {parts.map((part, index) => {
            const partKey = activityKey ? `${activityKey}:${partDisclosureId(part, index)}` : undefined;
            return (
              <ExecutionDisclosureContext.Provider key={partDisclosureId(part, index)} value={partKey}>
                <ExecutionDisclosureDefaultContext.Provider value={false}>
                  <PartView
                    part={part}
                    segmentKey={partDisclosureId(part, index)}
                    compact={compact}
                    markdownComponents={markdownComponents}
                    embedded
                    isStreaming={isStreaming && index === parts.length - 1}
                  />
                </ExecutionDisclosureDefaultContext.Provider>
              </ExecutionDisclosureContext.Provider>
            );
          })}
        </div>
      )}
    </div>
  );
}

function PartView({
  part,
  segmentKey,
  compact,
  markdownComponents,
  isStreaming,
  embedded = false,
  conversationId,
  agentId,
  onA2uiUserMessage,
}: {
  part: AgentMsgPart;
  segmentKey: string;
  compact: boolean;
  markdownComponents: Components;
  isStreaming?: boolean;
  embedded?: boolean;
  conversationId?: string;
  agentId?: string;
  onA2uiUserMessage?: (text: string) => void;
}) {
  if (part.type === 'a2ui') {
    return <A2uiPartHost messages={part.messages} conversationId={conversationId} agentId={agentId} onUserMessage={onA2uiUserMessage} />;
  }
  if (part.type === 'tool-call') return <ToolCallPart toolCall={part.toolCall} segmentKey={segmentKey} embedded={embedded} />;
  if (part.type === 'activity') return <ActivityPart activity={part.activity} segmentKey={segmentKey} />;
  if (part.type === 'acp-user-prompt') {
    if (part.resolved) {
      const labels = {
        answered: uiText('components.answered.236393'),
        skipped: uiText('components.ignored.488f1c'),
        cancelled: uiText('components.cancelled.519684'),
        declined: uiText('components.declined.1ffbc6'),
      };
      return (
        <section
          aria-label={uiText('components.response.to.request.6672d8')}
          style={{
            border: '1px solid var(--lk-border)',
            borderRadius: 8,
            padding: 10,
            fontSize: 12,
          }}
        >
          <strong>
            {part.prompt.title ?? uiText('components.user.input.requested.1d4d9c')} · {labels[part.resolved.outcome]}
          </strong>
          {part.prompt.questions.map((question) => {
            const selected = part.resolved?.answers?.find((answer) => answer.questionId === question.id)?.selectedOptionIds ?? [];
            return (
              <p key={question.id}>
                {question.prompt}
                {selected.length ? ` — ${selected.map((id) => question.options.find((option) => option.id === id)?.label ?? id).join(', ')}` : ''}
              </p>
            );
          })}
        </section>
      );
    }
    return <AcpUserPromptCard prompt={part.prompt} disabled onSubmit={() => undefined} />;
  }
  if (part.type === 'reasoning') return <ReasoningPart text={part.text} segmentKey={segmentKey} isActive={part.isActive} compact={compact} />;
  return (
    <ResponsePart
      text={part.text}
      segmentKey={segmentKey === 'text:0' ? undefined : segmentKey}
      compact={compact}
      markdownComponents={markdownComponents}
      isStreaming={isStreaming}
    />
  );
}

function ActivityPart({ activity, segmentKey }: { activity: Extract<AgentMsgPart, { type: 'activity' }>['activity']; segmentKey: string }) {
  if (activity.kind === 'action-surface') return <ActionSurfaceDetails activity={activity} />;
  if (activity.kind === 'cognitive-operation') return <CognitiveActivityPart activity={activity} />;
  const statusLabel =
    activity.status === 'running'
      ? uiText('components.in.progress.83fcae')
      : activity.status === 'done'
        ? uiText('components.completed.8fb556')
        : uiText('components.failed.5599c7');
  const detail =
    activity.status === 'running'
      ? uiText('components.lilka.is.summarizing.the.history.to.free.up.space.c291a0')
      : activity.status === 'done'
        ? uiText('components.the.context.has.been.reduced.and.execution.will.continue.78d8c6')
        : activity.error || uiText('components.compaction.did.not.produce.usable.context.d406a2');
  return (
    <div
      style={{
        border: '1px solid var(--lk-border)',
        borderRadius: 8,
        padding: '9px 10px',
        background: 'var(--lk-bg-2)',
        fontSize: 12,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 7,
          fontWeight: 650,
        }}
      >
        <Icon name="Minimize" size="sm" />
        <span>{uiText('components.context.compression.22aec2')}</span>
        <span
          style={{
            color: activity.status === 'error' ? 'var(--lk-err)' : 'var(--lk-fg-3)',
            fontWeight: 400,
          }}
        >
          · {statusLabel}
        </span>
      </div>
      <CommentSelectableContent source={detail} segmentKey={`${segmentKey}:detail`}>
        <div style={{ marginTop: 4, color: 'var(--lk-fg-3)', lineHeight: 1.45 }}>{detail}</div>
      </CommentSelectableContent>
      {activity.status === 'done' && activity.summary && (
        <details style={{ marginTop: 8 }}>
          <summary
            style={{
              cursor: 'pointer',
              color: 'var(--lk-fg-2)',
              fontWeight: 600,
            }}
          >
            {activity.fallbackUsed ? uiText('components.fallback.context.used.174808') : uiText('components.context.summarized.by.the.model.88a33c')}
          </summary>
          <CommentSelectableContent source={activity.summary} segmentKey={`${segmentKey}:summary`}>
            <pre
              style={{
                margin: '8px 0 0',
                whiteSpace: 'pre-wrap',
                overflowWrap: 'anywhere',
                color: 'var(--lk-fg-2)',
                font: 'inherit',
              }}
            >
              {activity.summary}
            </pre>
          </CommentSelectableContent>
        </details>
      )}
    </div>
  );
}

function CognitiveActivityPart({ activity }: { activity: CognitiveOperationActivity }) {
  const [open, setOpen] = useExecutionDisclosure(activity.status === 'error');
  const event = { type: 'cognitive.operation', payload: activity.payload };
  const presentation = cognitiveEventPresentation(event);
  if (!presentation) return null;
  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)} style={{ fontSize: 12, color: 'var(--lk-fg-2)', lineHeight: 1.5 }}>
      <summary
        style={{
          cursor: 'pointer',
          color: presentation.attention ? 'var(--lk-err)' : 'var(--lk-fg-2)',
        }}
      >
        {presentation.title}
        <span style={{ color: 'var(--lk-fg-3)' }}> · {presentation.summary}</span>
      </summary>
      <div style={{ padding: '8px 0' }}>
        <CognitiveOperationDetails event={event} />
      </div>
    </details>
  );
}

const MemoizedMarkdown = memo(function MemoizedMarkdown({ content, components }: { content: string; components: Components }) {
  const structured = parseOperationalResult(content);
  if (structured) return <OperationalResultView result={structured} />;
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
      {content}
    </ReactMarkdown>
  );
});

function ResponsePart({
  text,
  segmentKey,
  compact,
  markdownComponents,
  isStreaming,
}: {
  text: string;
  segmentKey?: string;
  compact: boolean;
  markdownComponents: Components;
  isStreaming?: boolean;
}) {
  const displayText = stripInlineReasoningTags(text).trim();
  const blocks = useMemo(() => (isStreaming ? streamingMarkdownBlocks(displayText) : null), [displayText, isStreaming]);
  if (!displayText) {
    return <span style={{ color: 'var(--lk-fg-3)' }}>{uiText('components.response.has.no.visible.text.b15d0b')}</span>;
  }
  const body = (
    <div
      style={{
        fontSize: `calc(${compact ? 12 : 13}px * var(--lk-chat-font-scale, 1))`,
        lineHeight: 1.58,
        color: 'var(--lk-fg)',
        minWidth: 0,
        maxWidth: '100%',
        overflowWrap: 'anywhere',
      }}
      dir="auto"
    >
      {isStreaming ? (
        <>
          {blocks?.completed.map((content, index) => (
            <MemoizedMarkdown key={index} content={content} components={markdownComponents} />
          ))}
          {blocks?.active &&
            (blocks.active.length > 16_384 ? (
              <div style={{ whiteSpace: 'pre-wrap' }} data-markdown-pending="large-active-region">
                {blocks.active}
              </div>
            ) : (
              <MemoizedMarkdown content={blocks.active} components={markdownComponents} />
            ))}
        </>
      ) : (
        <MemoizedMarkdown content={displayText} components={markdownComponents} />
      )}
    </div>
  );
  return (
    <CommentSelectableContent source={displayText} segmentKey={segmentKey} enabled={!isStreaming}>
      {body}
    </CommentSelectableContent>
  );
}

function titleCaseToolWord(value: string): string {
  return value
    .replace(/[_\-/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .map((word) => (word ? word[0].toUpperCase() + word.slice(1) : word))
    .join(' ');
}

/**
 * Human-friendly label for a tool call shown inside the Activity summary.
 * Prefers a clean verb (e.g. "Run Shell", "Read", "Fetch") over the raw tool
 * identifier — which for shell tools is the whole command. Falls back to a
 * generic "Agent Tool" for opaque ACP tools. Full details remain available in
 * the conversation's activity view.
 */
function isShellToolCall(toolCall: AgentMsgToolCall): boolean {
  const rawName = toolCall.name.trim();
  const kind = (toolCall.acpKind ?? '').trim().toLowerCase();
  return kind === 'execute' || kind === 'command' || kind === 'shell' || rawName === 'shell' || rawName === 'run_terminal_cmd' || rawName === 'bash';
}

function toolCallCaption(toolCall: AgentMsgToolCall, failure: ToolFailure | null): string {
  const base = friendlyToolName(toolCall);
  if (failure) return `${base}${uiText('components.tool.call.fail.suffix.9a2c4d')}`;
  return base;
}

const toolCallHeaderLabelStyle: CSSProperties = {
  whiteSpace: 'nowrap',
  flexShrink: 0,
  paddingRight: 2,
};

function toolCallChevronStyle(open: boolean): CSSProperties {
  return {
    flexShrink: 0,
    marginLeft: 1,
    opacity: 0.55,
    transform: open ? 'rotate(180deg)' : 'none',
    transition: 'transform 0.12s',
  };
}

function friendlyToolName(toolCall: AgentMsgToolCall): string {
  const rawName = toolCall.name.trim().replace(/^Running:\s*(@[^\s/]+\/[^\s]+)$/i, '$1');
  if (/^@[^\s/]+\/[^\s]+$/.test(rawName)) return rawName;
  const kind = (toolCall.acpKind ?? '').trim().toLowerCase();
  const looksLikeCommand = /[\s/]/.test(rawName) && (rawName.includes('&&') || rawName.includes('|') || rawName.split(/\s+/).length > 1);

  if (isShellToolCall(toolCall)) {
    return uiText('components.tool.run.shell.4a1b2c');
  }
  if (kind && kind !== 'other') return titleCaseToolWord(kind);
  // MCP-style "server/tool" → the tool segment.
  if (rawName.includes('/') && !looksLikeCommand) {
    const segment = rawName.split('/').pop() ?? rawName;
    return titleCaseToolWord(segment);
  }
  // A short, identifier-like name is safe to title-case; a long command string
  // is not a name — show a generic tool label instead.
  if (/^[A-Za-z][\w\s]*:\s+\S/.test(rawName) && !isShellToolCall(toolCall)) return rawName;
  if (rawName && !looksLikeCommand && rawName.length <= 40) return titleCaseToolWord(rawName);
  return uiText('components.tool.agent.tool.5c6d7e');
}

function ToolCallDetailRail() {
  return (
    <div
      aria-hidden="true"
      style={{
        width: 1,
        marginLeft: 7,
        background: 'color-mix(in srgb, var(--lk-border) 88%, transparent)',
        borderRadius: 1,
        flexShrink: 0,
        alignSelf: 'stretch',
      }}
    />
  );
}

function ToolCallDetailPayloads({
  detailsId,
  toolCall,
  hasInput,
  segmentKey,
  style,
}: {
  detailsId: string;
  toolCall: AgentMsgToolCall;
  hasInput: boolean;
  segmentKey: string;
  style?: CSSProperties;
}) {
  const inputSource = toolCall.input ?? '';
  const outputSource = toolCall.out ?? '';
  return (
    <div id={detailsId} style={{ display: 'flex', gap: 8, minWidth: 0, ...style }}>
      <ToolCallDetailRail />
      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        {hasInput ? (
          <CommentSelectableContent source={inputSource} segmentKey={`${segmentKey}:input`}>
            <ToolPayloadInspector label={uiText('components.input.73f831')} value={toolCall.input} floatingLabel />
          </CommentSelectableContent>
        ) : (
          <AcpToolMetadata toolCall={toolCall} segmentKey={segmentKey} />
        )}
        {toolCall.out ? (
          <CommentSelectableContent source={outputSource} segmentKey={`${segmentKey}:output`}>
            <ToolPayloadInspector label={uiText('components.output.70db5e')} value={toolCall.out} floatingLabel />
          </CommentSelectableContent>
        ) : null}
      </div>
    </div>
  );
}

function ToolCallPart({ toolCall: rawToolCall, segmentKey }: { toolCall: AgentMsgToolCall; segmentKey: string; embedded?: boolean }) {
  const disclosureKey = useContext(ExecutionDisclosureContext);
  const [open, setOpen] = usePresentationDisclosure(disclosureKey, false);
  const inheritedSecrets = useContext(ToolPresentationSecretsContext);
  const toolCall = useMemo(() => {
    const secrets = [...inheritedSecrets, ...collectPresentationSecrets(rawToolCall.input)];
    return {
      ...rawToolCall,
      name: redactPresentationText(rawToolCall.name, secrets),
      input: formatProtectedToolPayload(rawToolCall.input, secrets),
      out: rawToolCall.out === undefined ? undefined : formatProtectedToolPayload(rawToolCall.out, secrets),
      errorMessage: rawToolCall.errorMessage ? redactPresentationText(rawToolCall.errorMessage, secrets) : undefined,
    };
  }, [rawToolCall, inheritedSecrets]);
  const detailsId = useId();
  const [htmlOpen, setHtmlOpen] = useState(false);
  const failure = describeToolFailure(toolCall);
  const caption = toolCallCaption(toolCall, failure);
  const htmlRender = useMemo(() => parseHtmlRenderMarker(toolCall.out), [toolCall.out]);
  const hasInput = hasMeaningfulToolPayload(toolCall.input);
  const headerPointerStart = useRef<{ x: number; y: number } | null>(null);
  const suppressHeaderToggleRef = useRef(false);
  const toggleToolCallOpen = () => setOpen(!open);
  const handleToolCallHeaderPointerDown = (event: PointerEvent<HTMLElement>) => {
    headerPointerStart.current = { x: event.clientX, y: event.clientY };
  };
  const handleToolCallCaptionMouseUp = (event: MouseEvent<HTMLElement>) => {
    const nativeSelection = window.getSelection();
    if (nativeSelection && !nativeSelection.isCollapsed && nativeSelection.containsNode(event.currentTarget, true)) {
      suppressHeaderToggleRef.current = true;
      return;
    }
    const start = headerPointerStart.current;
    if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) {
      suppressHeaderToggleRef.current = true;
    }
  };
  const handleToolCallHeaderClick = (event: MouseEvent<HTMLElement>) => {
    const start = headerPointerStart.current;
    headerPointerStart.current = null;
    if (suppressHeaderToggleRef.current) {
      suppressHeaderToggleRef.current = false;
      return;
    }
    if (event.currentTarget.querySelector('[data-message-active-selection]')) return;
    if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) return;
    toggleToolCallOpen();
  };
  const handleToolCallHeaderKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    toggleToolCallOpen();
  };
  return (
    <div style={{ minWidth: 0 }} data-tool-call-id={toolCall.id} data-tool-error={Boolean(failure)}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailsId}
        aria-label={uiText('components.details.for.tool.18d80c', {
          value0: open ? uiText('components.hide.4f5841') : uiText('components.show.906dc6'),
          value1: caption,
        })}
        onPointerDown={handleToolCallHeaderPointerDown}
        onClick={handleToolCallHeaderClick}
        onKeyDown={handleToolCallHeaderKeyDown}
        style={{
          backdropFilter: 'none',
          WebkitBackdropFilter: 'none',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 4,
          maxWidth: '100%',
          border: 0,
          background: 'transparent',
          padding: 0,
          margin: 0,
          textAlign: 'left',
          cursor: 'pointer',
          fontFamily: 'var(--lk-ff)',
          fontSize: 11.5,
          lineHeight: 1.45,
          color: failure ? 'var(--lk-err)' : 'var(--lk-fg-3)',
        }}
      >
        <CommentSelectableContent source={caption} segmentKey={`${segmentKey}:header`}>
          {/* biome-ignore lint/a11y/noStaticElementInteractions: caption text selection for comment workflow */}
          <span
            style={{
              ...toolCallHeaderLabelStyle,
              minWidth: 0,
              userSelect: 'text',
              cursor: 'text',
              color: 'inherit',
              fontSize: 'inherit',
            }}
            title={toolCall.name}
            onMouseUp={handleToolCallCaptionMouseUp}
          >
            {caption}
          </span>
        </CommentSelectableContent>
        <Icon
          name="Chev"
          size="sm"
          style={{
            ...toolCallChevronStyle(open),
            flexShrink: 0,
            pointerEvents: 'none',
          }}
        />
      </button>
      {open && (
        <>
          {htmlRender && (
            <details
              open={htmlOpen}
              onToggle={(event) => setHtmlOpen(event.currentTarget.open)}
              style={{
                marginTop: 6,
                marginLeft: 16,
                color: 'var(--lk-fg-3)',
                fontSize: 11,
              }}
            >
              <summary
                style={{
                  cursor: 'pointer',
                  fontFamily: 'var(--lk-ff)',
                  userSelect: 'none',
                }}
              >
                HTML Preview
              </summary>
              {htmlOpen && <CodeModeHtmlPreview html={htmlRender.html} title={htmlRender.title} />}
            </details>
          )}
          <ToolCallDetailPayloads detailsId={detailsId} toolCall={toolCall} hasInput={hasInput} segmentKey={segmentKey} style={{ marginTop: 6 }} />
        </>
      )}
    </div>
  );
}

function hasMeaningfulToolPayload(value: string): boolean {
  const normalized = value.trim();
  if (normalized === '' || normalized === '{}' || normalized === 'null' || normalized === 'undefined') return false;
  try {
    const parsed = JSON.parse(normalized) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const keys = Object.keys(parsed);
      if (keys.length === 1 && keys[0] === '_toolName') return false;
    }
  } catch {
    // Non-JSON payloads are shown as-is.
  }
  return true;
}

function AcpToolMetadata({ toolCall, segmentKey }: { toolCall: AgentMsgToolCall; segmentKey: string }) {
  const [mcpServer, mcpTool] = toolCall.name.includes('/') ? toolCall.name.split('/', 2) : [null, toolCall.name];
  const source = mcpServer
    ? `MCP ${mcpServer} · ${mcpTool}${toolCall.acpKind ? `\nACP type: ${toolCall.acpKind}` : ''}`
    : `Tool: ${toolCall.name}${toolCall.acpKind ? `\nACP type: ${toolCall.acpKind}` : ''}`;
  return (
    <CommentSelectableContent source={source} segmentKey={`${segmentKey}:meta`}>
      <div
        style={{
          color: 'var(--lk-fg-3)',
          fontFamily: 'var(--lk-ff)',
          fontSize: 11.5,
          lineHeight: 1.45,
          userSelect: 'text',
        }}
      >
        {mcpServer ? (
          <div>
            MCP <b style={{ color: 'var(--lk-fg-2)' }}>{mcpServer}</b> {uiText('components.tool.788048')} <b style={{ color: 'var(--lk-fg-2)' }}>{mcpTool}</b>
          </div>
        ) : (
          <div>
            {uiText('components.tool.d4dfd0')} <b style={{ color: 'var(--lk-fg-2)' }}>{toolCall.name}</b>
          </div>
        )}
        {toolCall.acpKind ? (
          <div style={{ marginTop: 4 }}>
            {uiText('components.acp.type.f4ac3b')} {toolCall.acpKind}
          </div>
        ) : null}
        {toolCall.acpKind ? (
          // The ACP-specific note only makes sense for an actual ACP tool call.
          <div style={{ marginTop: 6 }}>{uiText('components.the.acp.provider.did.not.send.arguments.for.this.811088')}</div>
        ) : (
          // A local tool (files/terminal/MCP) that takes no arguments is normal —
          // do not imply an ACP error; just note there were no arguments.
          <div style={{ marginTop: 6 }}>{uiText('components.this.tool.was.called.without.arguments.9f2b71')}</div>
        )}
      </div>
    </CommentSelectableContent>
  );
}

function ReasoningPart({ text, segmentKey, isActive, compact }: { text: string; segmentKey: string; isActive?: boolean; compact: boolean }) {
  const displayText = text || uiText('components.no.reasoning.details.632ad2');
  return (
    <div data-reasoning-part="" style={{ minWidth: 0 }}>
      <CommentSelectableContent source={displayText} segmentKey={segmentKey}>
        <div
          style={{
            whiteSpace: 'pre-wrap',
            overflowWrap: 'anywhere',
            wordBreak: 'break-word',
            fontSize: `calc(${compact ? 12 : 13}px * var(--lk-chat-font-scale, 1))`,
            lineHeight: 1.58,
            fontStyle: 'normal',
            color: 'color-mix(in srgb, var(--lk-fg) 58%, transparent)',
            userSelect: 'text',
            cursor: 'text',
          }}
          dir="auto"
          aria-live={isActive ? 'polite' : undefined}
        >
          {displayText}
        </div>
      </CommentSelectableContent>
    </div>
  );
}

function groupPartsByAgent(parts: AgentMsgPart[]): Array<{ name: string; parts: AgentMsgPart[] }> {
  const groups: Array<{ name: string; parts: AgentMsgPart[] }> = [];
  const byName = new Map<string, AgentMsgPart[]>();
  for (const part of parts) {
    const name = getPartAgentName(part) ?? uiText('components.agent.354b2d');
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
  if (part.type === 'acp-user-prompt' || part.type === 'a2ui') return undefined;
  return part.agentName;
}

interface ToolFailure {
  label: string;
  what: string;
  why: string;
  next: string;
}

function describeToolFailure(toolCall: AgentMsgToolCall): ToolFailure | null {
  const message = toolCall.errorMessage ?? extractStructuredToolErrorMessage(toolCall.out);
  if (toolCall.status !== 'error' && toolCall.status !== 'denied' && !message) return null;
  if (!message && toolCall.status !== 'denied') return null;
  const normalized = `${toolCall.status ?? ''} ${message ?? ''}`.toLowerCase();
  const label =
    toolCall.status === 'denied' || normalized.includes('denied') || normalized.includes('permission')
      ? uiText('components.blocked.068f78')
      : uiText('components.failed.5599c7');
  const why =
    label === uiText('components.blocked.068f78')
      ? uiText('components.likely.cause.tool.permission.denied.missing.credentials.or.agent.45df5c')
      : normalized.includes('timeout') || normalized.includes('timed out')
        ? uiText('components.likely.cause.timeout.slow.external.service.or.unresponsive.local.0dd53b')
        : normalized.includes('not found') || normalized.includes('enoent')
          ? uiText('components.likely.cause.path.resource.or.command.not.found.in.d5449e')
          : uiText('components.likely.cause.tool.error.incomplete.configuration.or.invalid.response.db50ed');
  return {
    label,
    what: message
      ? uiText('components.what.happened.ae9124', { value0: message })
      : uiText('components.what.happened.the.call.ended.without.a.usable.result.f64794'),
    why,
    next: uiText('components.next.step.check.the.full.log.adjust.the.agent.5ec820'),
  };
}

/** Renders ordered agent parts (text, reasoning, tool calls) without the full bubble chrome. */
export function AgentMsgPartsList({ parts, compact = true }: { parts: AgentMsgPart[]; compact?: boolean }) {
  const markdownComponents = useMemo(() => buildMarkdownComponents(compact), [compact]);
  if (parts.length === 0) return null;
  return <OrderedParts parts={parts} compact={compact} markdownComponents={markdownComponents} isStreaming={false} />;
}
