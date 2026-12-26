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
import { AcpUserPromptCard } from '@/client/lilka/components/molecules/AcpUserPromptCard/index';
import { ActionSurfaceDetails } from '@/client/lilka/components/molecules/ActionSurfaceDetails';
import { CognitiveOperationDetails, cognitiveEventPresentation } from '@/client/lilka/components/molecules/CognitiveOperationDetails';
import { ConversationMessageLabel } from '@/client/lilka/components/molecules/ConversationMessageLabel';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Panel } from '@/client/lilka/components/ui/panel';
import { Text } from '@/client/lilka/components/ui/text';
import {
  ChainOfThought,
  ChainOfThoughtContent,
  ChainOfThoughtHeader,
  MessageResponse,
  Reasoning,
  ReasoningContent,
  ReasoningTrigger,
  Terminal,
  Tool,
  ToolContent,
  ToolHeader,
} from '@/client/lilka/components/vendor/ai-elements';
import { usePresentationDisclosure } from '@/client/lilka/contexts/ConversationPresentationContext';
import { ConversationProgressContext } from '@/client/lilka/contexts/ConversationProgressContext';
import { conversationReadabilityStyle, useConversationReadability } from '@/client/lilka/contexts/ConversationReadabilityContext';
import { A2uiPartHost } from '@/client/lilka/features/chat/components/A2uiPart/A2uiPartHost';
import { ConfigCardPreview, parseConfigRenderMarker } from '@/client/lilka/features/chat/components/ConfigCardPreview';
import { t as uiText } from '@/client/lilka/i18n';
import type { CognitiveOperationActivity } from '@/client/lilka/utils/cognitive-operation-activity';
import { conversationMessageIdentity, sentConversationMessages } from '@/client/lilka/utils/conversation-message';
import type { ConversationProgress } from '@/client/lilka/utils/conversation-progress';
import { extractStructuredToolErrorMessage } from '../../../utils/infer-tool-output-status';
import { stripInlineReasoningTags } from '../../../utils/reasoningText';
import { Chip } from '../../atoms/Chip';
import { Icon } from '../../atoms/Icon';
import { messageContentToText, type RenderableMessageContent } from '../MessageContent';
import { StreamingIndicator, type StreamingPhase } from '../StreamingIndicator';
import { resolveStreamingStatusPhrases } from '../StreamingIndicator/streaming-status-phrases';
import type { AgentMsgPart, AgentMsgToolCall } from './AgentMsg.helpers';
import styles from './AgentMsg.module.css';
import { buildProtectedToolCallModel } from './agent-ui.adapter';
import { CodeModeHtmlPreview, parseHtmlRenderMarker } from './CodeModeHtmlPreview';
import { DelegationCardPreview, parseDelegationRenderMarker } from './DelegationCardPreview';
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
import { ExplorationDossierCard } from './ExplorationDossierCard';
import { extractExplorationDossierPresentation } from './exploration-dossier.helpers';
import { FileEditDiffCard } from './FileEditDiffCard';
import { extractFileEditDiffPresentation } from './file-edit-diff.helpers';
import { GenerationMetricsView } from './GenerationMetricsView';
import { InlineDelegationCard, parseInlineDelegationMarker } from './InlineDelegationCard';
import { MediaResultPreview, parseMediaRenderMarker } from './MediaResultPreview';
import { OperationalResultView, parseOperationalResult } from './OperationalResultView';
import { SecretRequestCard } from './SecretRequestCard';
import { parseSecretRequestRenderMarker } from './secret-request.helpers';
import { ToolPayloadInspector } from './ToolPayloadInspector';
import { classifyToolAction, isInternalTelemetryPart, summarizeActivitySegment, type ToolActionCategory } from './tool-action-summary.helpers';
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
const MessageProjectIdContext = createContext<string | null | undefined>(undefined);
const MessageUserReplyContext = createContext<((text: string) => void) | undefined>(undefined);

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
  messageId?: string;
  projectId?: string | null;
  agentId?: string;
  onA2uiUserMessage?: (text: string) => void;
  /** Opens the detailed execution & trace debugger for this conversation (optionally focusing this message). */
  onInspectActivity?: (messageId?: string) => void;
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
  messageId,
  projectId,
  agentId,
  onA2uiUserMessage,
  onInspectActivity,
}: AgentMsgProps) {
  const readability = conversationReadabilityStyle(useConversationReadability().preference);
  const displayBody = stripInlineReasoningTags(messageContentToText(body));
  const renderParts = useMemo(() => {
    const built = buildRenderParts(parts, displayBody, tools);
    // In project conversations (where full execution traces live in ConversationActivity / ConversationDebugger),
    // keep internal engine telemetry out of the clean chat view unless it failed.
    const result = projectId ? built.filter((part) => !isInternalTelemetryPart(part)) : built;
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
  }, [parts, displayBody, tools, awaitingUserPrompt, awaitingToolCallId, projectId]);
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
  const renderPresentedParts = (selected: AgentMsgPart[], streaming: boolean, activityDisclosureKey?: string) => (
    <MessageProjectIdContext.Provider value={projectId}>
      <MessageUserReplyContext.Provider value={onA2uiUserMessage}>
        {groupByAgent && selected.some((part) => getPartAgentName(part)) ? (
          <ActivitySummaryContext.Provider value={activitySummary ?? null}>
            <AgentPartGroups
              parts={selected}
              compact={compact}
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
              isStreaming={streaming}
              conversationId={conversationId}
              agentId={agentId}
              onA2uiUserMessage={onA2uiUserMessage}
              awaitingUserPrompt={awaitingUserPrompt}
              tools={tools}
              activityDisclosureKey={activityDisclosureKey}
            />
          </ActivitySummaryContext.Provider>
        )}
      </MessageUserReplyContext.Provider>
    </MessageProjectIdContext.Provider>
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
        <div key={message.key} className={styles.sentMessage}>
          <Text as="div" size={12} tone="secondary">
            <ConversationMessageLabel
              direction="outgoing"
              conversationId={message.targetConversationId}
              title={message.targetConversationTitle}
              projectId={projectId}
            />
          </Text>
          <div className={styles.preWrap}>{message.message}</div>
          {message.deliveryReceipt && (
            <Text
              as="div"
              size={12}
              tone="secondary"
              className={styles.receipt}
              data-testid="subagent-delivery-receipt"
              data-execution-status={message.deliveryReceipt.executionStatus}
            >
              <div>
                {uiText('chat.delivery.received')} · {uiText(`chat.delivery.${message.deliveryReceipt.executionStatus}`)}
              </div>
              {message.deliveryReceipt.text && <div className={styles.receiptText}>{message.deliveryReceipt.text}</div>}
              {message.deliveryReceipt.error && (
                <Text as="div" role="status" tone="err" className={styles.receiptError}>
                  {message.deliveryReceipt.error}
                </Text>
              )}
            </Text>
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
        <Text as="div" size={11} tone="accent" className={styles.handoff}>
          <Icon name="Split" size="sm" />
          <span className={styles.handoffText} dir="auto">
            {handoff}
          </span>
        </Text>
      )}

      <GenerationMetricsView outputText={displayBody} telemetry={generationMetrics} usage={usage} duration={duration} streaming={isStreaming} />
      {(responseText.trim() || (!isStreaming && onInspectActivity)) && (
        <Inline gap={4} align="center" className={styles.copyRow}>
          {responseText.trim() ? (
            <button
              className={`lk-agent-response-copy ${styles.copyButton}`}
              type="button"
              aria-label={copiedText === responseText ? uiText('chat.response.copied') : uiText('chat.copy.response')}
              title={copiedText === responseText ? uiText('chat.response.copied') : uiText('chat.copy.response')}
              onClick={() => void copyResponse()}
            >
              <Icon name="Copy" size="sm" />
            </button>
          ) : null}
          {!isStreaming && onInspectActivity ? (
            <button
              className={`lk-agent-response-copy ${styles.copyButton}`}
              type="button"
              aria-label={uiText('chat.inspect.activity')}
              title={uiText('chat.inspect.activity')}
              onClick={() => onInspectActivity(messageId)}
            >
              <Icon name="Activity" size="sm" />
              <span>{uiText('chat.inspect.short')}</span>
            </button>
          ) : null}
          {copyFailed && (
            <Text as="span" role="status" size={12} tone="secondary">
              {uiText('chat.response.copy.failed')}
            </Text>
          )}
        </Inline>
      )}
    </>
  );

  if (hideIdentity) {
    return (
      <article className={`lk-agent-response ${styles.responseHiddenIdentity}`} aria-label={uiText('components.assistant.response.bb6c47')} style={readability}>
        <div className={styles.responseContent}>{content}</div>
      </article>
    );
  }

  return (
    <article
      className={`lk-agent-response ${styles.responseRoot}`}
      aria-label={uiText('components.response.from.ba1989', {
        value0: displayAgentName,
      })}
      style={readability}
    >
      <div className={styles.avatar} style={{ background: agentColor }} aria-hidden="true" title={displayAgentName}>
        {agentAvatar}
      </div>

      <div className={styles.body}>
        <Inline gap={6} align="center" className={styles.identityRow}>
          <span className={styles.agentName} title={displayAgentName} dir="auto">
            {displayAgentName}
          </span>
          <Chip className={styles.agentChip}>{uiText('components.agent.168fed')}</Chip>
        </Inline>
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
    <div className={styles.partsColumn}>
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
  isStreaming,
  awaitingUserPrompt = false,
  tools,
  activityDisclosureKey,
}: {
  parts: AgentMsgPart[];
  compact: boolean;
  isStreaming: boolean;
  awaitingUserPrompt?: boolean;
  tools?: AgentMsgToolCall[];
  activityDisclosureKey?: string;
}) {
  const groups = groupPartsByAgent(parts);
  const { phase, toolName } = deriveStreamingPhase(parts, tools ?? [], awaitingUserPrompt);
  return (
    <div className={styles.groupsScroller}>
      <div className={styles.groupsRow}>
        {groups.map((group) => (
          <Panel as="div" key={group.name} tone="muted" radius={8} padding={10} style={{ minWidth: 0 }}>
            <Text as="div" size={11} weight={600} tone="secondary" className={styles.groupTitle} title={group.name} dir="auto">
              {group.name}
            </Text>
            <OrderedParts
              parts={group.parts}
              compact={compact}
              isStreaming={false}
              activityDisclosureKey={activityDisclosureKey ? `${activityDisclosureKey}:${group.name}` : undefined}
            />
          </Panel>
        ))}
      </div>
      {isStreaming && <StreamingIndicator phase={phase} toolName={toolName} />}
    </div>
  );
}

function formatSmartActivitySummary(parts: readonly AgentMsgPart[]): string | null {
  const stats = summarizeActivitySegment(parts);
  if (stats.totalTools === 0) return null;
  const segments: string[] = [];
  if (stats.readCount > 0) {
    segments.push(uiText(stats.readCount === 1 ? 'chat.activity.readOne' : 'chat.activity.readMany', { count: stats.readCount }));
  }
  if (stats.searchCount > 0) {
    segments.push(uiText(stats.searchCount === 1 ? 'chat.activity.searchOne' : 'chat.activity.searchMany', { count: stats.searchCount }));
  }
  if (stats.shellCount > 0) {
    segments.push(uiText(stats.shellCount === 1 ? 'chat.activity.shellOne' : 'chat.activity.shellMany', { count: stats.shellCount }));
  }
  if (stats.editCount > 0) {
    segments.push(uiText(stats.editCount === 1 ? 'chat.activity.editOne' : 'chat.activity.editMany', { count: stats.editCount }));
  }
  if (stats.webCount > 0) {
    segments.push(uiText(stats.webCount === 1 ? 'chat.activity.webOne' : 'chat.activity.webMany', { count: stats.webCount }));
  }
  if (stats.otherToolCount > 0) {
    segments.push(uiText(stats.otherToolCount === 1 ? 'chat.activity.actionOne' : 'chat.activity.actionMany', { count: stats.otherToolCount }));
  }
  if (stats.errorCount > 0) {
    segments.push(uiText('chat.activity.errorCount', { count: stats.errorCount }));
  }
  return segments.length > 0 ? segments.join(' · ') : null;
}

function ExecutionActivityDropdown({
  parts,
  compact,
  isStreaming,
  summaryIndex,
  useGeneratedSummary,
}: {
  parts: AgentMsgPart[];
  compact: boolean;
  isStreaming: boolean;
  summaryIndex: number;
  useGeneratedSummary: boolean;
}) {
  const detailsId = useId();
  const [open, setOpen] = useExecutionDisclosure(false);
  const activityKey = useContext(ExecutionDisclosureContext);
  const summaryPresets = resolveStreamingStatusPhrases('generating', undefined);
  const persistedSummary = useContext(ActivitySummaryContext);
  const configuredSummary = summaryPresets[summaryIndex % Math.max(summaryPresets.length, 1)];
  const cognitiveOnly =
    parts.some((part) => part.type === 'activity' && part.activity.kind === 'cognitive-operation') && !parts.some((part) => part.type === 'tool-call');
  const smartSummary = !cognitiveOnly ? formatSmartActivitySummary(parts) : null;
  const fallbackSummary = isStreaming
    ? cognitiveOnly
      ? uiText('components.activity.c1076f')
      : configuredSummary
    : (smartSummary ?? uiText('components.activity.c1076f'));
  const phrase = ((useGeneratedSummary ? persistedSummary?.trim() : '') || fallbackSummary) ?? uiText('components.activity.c1076f');
  const expanded = isStreaming || open;
  return (
    <ChainOfThought open={expanded} onOpenChange={setOpen} className={styles.activityRoot}>
      <ChainOfThoughtHeader
        isStreaming={isStreaming}
        aria-controls={detailsId}
        aria-label={uiText('components.execution.activity.dropdown.a7e2c1', {
          value0: expanded ? uiText('components.hide.4f5841') : uiText('components.show.906dc6'),
        })}
      >
        {phrase}
      </ChainOfThoughtHeader>
      <ChainOfThoughtContent id={detailsId} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
        {parts.map((part, index) => {
          const partKey = activityKey ? `${activityKey}:${partDisclosureId(part, index)}` : undefined;
          return (
            <ExecutionDisclosureContext.Provider key={partDisclosureId(part, index)} value={partKey}>
              <ExecutionDisclosureDefaultContext.Provider value={false}>
                <PartView
                  part={part}
                  segmentKey={partDisclosureId(part, index)}
                  compact={compact}
                  embedded
                  isStreaming={isStreaming && index === parts.length - 1}
                />
              </ExecutionDisclosureDefaultContext.Provider>
            </ExecutionDisclosureContext.Provider>
          );
        })}
      </ChainOfThoughtContent>
    </ChainOfThought>
  );
}

function PartView({
  part,
  segmentKey,
  compact,
  isStreaming,
  embedded = false,
  conversationId,
  agentId,
  onA2uiUserMessage,
}: {
  part: AgentMsgPart;
  segmentKey: string;
  compact: boolean;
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
        <section aria-label={uiText('components.response.to.request.6672d8')} className={styles.acpResolved}>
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
  if (part.type === 'reasoning') return <ReasoningPart text={part.text} segmentKey={segmentKey} isActive={part.isActive} />;
  return <ResponsePart text={part.text} segmentKey={segmentKey === 'text:0' ? undefined : segmentKey} compact={compact} isStreaming={isStreaming} />;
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
    <Panel as="div" tone="muted" radius={8} className={styles.compactionPanel}>
      <div className={styles.compactionHeader}>
        <Icon name="Minimize" size="sm" />
        <span>{uiText('components.context.compression.22aec2')}</span>
        <span className={styles.compactionStatus} style={{ color: activity.status === 'error' ? 'var(--lk-err)' : 'var(--lk-fg-3)' }}>
          · {statusLabel}
        </span>
      </div>
      <CommentSelectableContent source={detail} segmentKey={`${segmentKey}:detail`}>
        <Text as="div" tone="muted" leading={1.45} className={styles.compactionDetail}>
          {detail}
        </Text>
      </CommentSelectableContent>
      {activity.status === 'done' && activity.summary && (
        <details className={styles.compactionSummaryDetails}>
          <summary className={styles.compactionSummary}>
            {activity.fallbackUsed ? uiText('components.fallback.context.used.174808') : uiText('components.context.summarized.by.the.model.88a33c')}
          </summary>
          <CommentSelectableContent source={activity.summary} segmentKey={`${segmentKey}:summary`}>
            <pre className={styles.compactionSummaryText}>{activity.summary}</pre>
          </CommentSelectableContent>
        </details>
      )}
    </Panel>
  );
}

function CognitiveActivityPart({ activity }: { activity: CognitiveOperationActivity }) {
  const [open, setOpen] = useExecutionDisclosure(activity.status === 'error');
  const event = { type: 'cognitive.operation', payload: activity.payload };
  const presentation = cognitiveEventPresentation(event);
  if (!presentation) return null;
  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)} className={styles.cognitiveDetails}>
      <summary className={styles.cognitiveSummary} style={{ color: presentation.attention ? 'var(--lk-err)' : 'var(--lk-fg-2)' }}>
        {presentation.title}
        <Text as="span" tone="muted">
          {' '}
          · {presentation.summary}
        </Text>
      </summary>
      <div className={styles.cognitiveBody}>
        <CognitiveOperationDetails event={event} />
      </div>
    </details>
  );
}

const MemoizedMarkdown = memo(function MemoizedMarkdown({ content, isStreaming }: { content: string; isStreaming?: boolean }) {
  const structured = parseOperationalResult(content);
  if (structured) return <OperationalResultView result={structured} />;
  return <MessageResponse isStreaming={isStreaming}>{content}</MessageResponse>;
});

function ResponsePart({ text, segmentKey, compact, isStreaming }: { text: string; segmentKey?: string; compact: boolean; isStreaming?: boolean }) {
  const displayText = stripInlineReasoningTags(text).trim();
  if (!displayText) {
    return (
      <Text as="span" tone="muted">
        {uiText('components.response.has.no.visible.text.b15d0b')}
      </Text>
    );
  }
  const body = (
    <div className={styles.responseBody} style={{ fontSize: `calc(${compact ? 12 : 13}px * var(--lk-chat-font-scale, 1))` }} dir="auto">
      {isStreaming && displayText.length > 32_768 ? (
        <div className={styles.preWrap} data-markdown-pending="large-active-region">
          {displayText}
        </div>
      ) : (
        <MemoizedMarkdown content={displayText} isStreaming={isStreaming} />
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
  return <div aria-hidden="true" className={styles.detailRail} />;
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
    <div id={detailsId} className={styles.detailPayloads} style={style}>
      <ToolCallDetailRail />
      <Stack gap={8} className={styles.detailStack}>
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
      </Stack>
    </div>
  );
}

function toolCategoryIcon(category: ToolActionCategory): 'File' | 'Terminal' | 'Search' | 'Web' | 'Agents' | 'Activity' {
  switch (category) {
    case 'read':
    case 'edit':
      return 'File';
    case 'shell':
      return 'Terminal';
    case 'search':
      return 'Search';
    case 'web':
      return 'Web';
    case 'agent':
      return 'Agents';
    default:
      return 'Activity';
  }
}

function ToolCallPart({ toolCall: rawToolCall, segmentKey, embedded }: { toolCall: AgentMsgToolCall; segmentKey: string; embedded?: boolean }) {
  const disclosureKey = useContext(ExecutionDisclosureContext);
  const messageProjectId = useContext(MessageProjectIdContext);
  const onUserReply = useContext(MessageUserReplyContext);
  const [open, setOpen] = usePresentationDisclosure(disclosureKey, false);
  const inheritedSecrets = useContext(ToolPresentationSecretsContext);
  const { toolCall, uiState, errorSummary, durationLabel } = useMemo(
    () => buildProtectedToolCallModel(rawToolCall, inheritedSecrets),
    [rawToolCall, inheritedSecrets],
  );
  const detailsId = useId();
  const [htmlOpen, setHtmlOpen] = useState(false);
  const failure = describeToolFailure(toolCall);
  const caption = toolCallCaption(toolCall, failure);
  const actionMeta = useMemo(() => classifyToolAction(toolCall), [toolCall]);
  const htmlRender = useMemo(() => parseHtmlRenderMarker(toolCall.out), [toolCall.out]);
  const configRender = useMemo(() => parseConfigRenderMarker(toolCall.out), [toolCall.out]);
  const secretRequestRender = useMemo(() => parseSecretRequestRenderMarker(toolCall.out), [toolCall.out]);
  const delegationRender = useMemo(() => parseDelegationRenderMarker(toolCall.out), [toolCall.out]);
  const inlineDelegationRender = useMemo(() => parseInlineDelegationMarker(toolCall.out), [toolCall.out]);
  const mediaRender = useMemo(() => parseMediaRenderMarker(toolCall.out), [toolCall.out]);
  const fileEditDiff = useMemo(() => extractFileEditDiffPresentation(toolCall), [toolCall]);
  const explorationDossier = useMemo(() => extractExplorationDossierPresentation(toolCall), [toolCall]);
  const hasInput = hasMeaningfulToolPayload(toolCall.input);
  const headerPointerStart = useRef<{ x: number; y: number } | null>(null);
  const suppressHeaderToggleRef = useRef(false);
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
      event.preventDefault();
      return;
    }
    if (event.currentTarget.querySelector('[data-message-active-selection]')) {
      event.preventDefault();
      return;
    }
    if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) {
      event.preventDefault();
    }
  };
  const handleToolCallHeaderKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    setOpen(!open);
  };
  if (inlineDelegationRender && !toolCall.children?.length) {
    return (
      <div
        className={`${styles.toolCallRoot}${embedded ? ` ${styles.toolCallEmbedded}` : ''}`}
        data-tool-call-id={toolCall.id}
        data-tool-error={inlineDelegationRender.status === 'error' ? 'true' : 'false'}
      >
        <InlineDelegationCard {...inlineDelegationRender} />
      </div>
    );
  }
  if (secretRequestRender && !failure && !toolCall.children?.length) {
    return (
      <div className={`${styles.toolCallRoot}${embedded ? ` ${styles.toolCallEmbedded}` : ''}`} data-tool-call-id={toolCall.id} data-tool-error="false">
        <SecretRequestCard marker={secretRequestRender} projectId={messageProjectId} onContinue={onUserReply} />
      </div>
    );
  }
  if (explorationDossier && !failure && !htmlRender && !configRender && !delegationRender && !toolCall.children?.length) {
    return (
      <div className={`${styles.toolCallRoot}${embedded ? ` ${styles.toolCallEmbedded}` : ''}`} data-tool-call-id={toolCall.id} data-tool-error="false">
        <ExplorationDossierCard presentation={explorationDossier} defaultOpen />
      </div>
    );
  }
  if (fileEditDiff && !failure && !htmlRender && !configRender && !delegationRender && !toolCall.children?.length) {
    return (
      <div className={`${styles.toolCallRoot}${embedded ? ` ${styles.toolCallEmbedded}` : ''}`} data-tool-call-id={toolCall.id} data-tool-error="false">
        <FileEditDiffCard presentation={fileEditDiff} defaultOpen />
      </div>
    );
  }
  const compactErrorSummary = failure ? (errorSummary ?? null) : null;
  const targetWithDuration = [actionMeta.target, durationLabel].filter(Boolean).join(' · ') || null;
  return (
    <Tool open={open} onOpenChange={setOpen} embedded={embedded} data-tool-call-id={toolCall.id} data-tool-error={Boolean(failure)}>
      <ToolHeader
        icon={<Icon name={toolCategoryIcon(actionMeta.category)} size="sm" aria-hidden="true" />}
        title={
          <CommentSelectableContent source={caption} segmentKey={`${segmentKey}:header`}>
            {/* biome-ignore lint/a11y/noStaticElementInteractions: caption text selection for comment workflow */}
            <span title={toolCall.name} onMouseUp={handleToolCallCaptionMouseUp}>
              {caption}
            </span>
          </CommentSelectableContent>
        }
        target={targetWithDuration}
        state={uiState}
        aria-controls={detailsId}
        aria-label={uiText('components.details.for.tool.18d80c', {
          value0: open ? uiText('components.hide.4f5841') : uiText('components.show.906dc6'),
          value1: caption,
        })}
        onPointerDown={handleToolCallHeaderPointerDown}
        onClick={handleToolCallHeaderClick}
        onKeyDown={handleToolCallHeaderKeyDown}
      />
      {!open && compactErrorSummary ? (
        <div className={styles.toolCallErrorPreview} title={compactErrorSummary}>
          {compactErrorSummary}
        </div>
      ) : null}
      {fileEditDiff ? <FileEditDiffCard presentation={fileEditDiff} defaultOpen hasError={Boolean(failure)} /> : null}
      {mediaRender ? <MediaResultPreview marker={mediaRender} /> : null}
      <ToolContent>
        {htmlRender && (
          <details open={htmlOpen} onToggle={(event) => setHtmlOpen(event.currentTarget.open)} className={styles.htmlPreview}>
            <summary className={styles.htmlPreviewSummary}>HTML Preview</summary>
            {htmlOpen && <CodeModeHtmlPreview html={htmlRender.html} title={htmlRender.title} />}
          </details>
        )}
        {configRender && <ConfigCardPreview section={configRender.section} title={configRender.title} />}
        {secretRequestRender && <SecretRequestCard marker={secretRequestRender} projectId={messageProjectId} onContinue={onUserReply} />}
        {delegationRender && <DelegationCardPreview {...delegationRender} />}
        {inlineDelegationRender && <InlineDelegationCard {...inlineDelegationRender} />}
        {toolCall.children?.length ? (
          <div className={styles.codeModeChildren}>
            {toolCall.children.map((child) => (
              <ExecutionDisclosureContext.Provider key={child.id} value={`${disclosureKey ?? segmentKey}:code:${child.id}`}>
                <ToolCallPart toolCall={child} segmentKey={`${segmentKey}:code:${child.id}`} embedded />
              </ExecutionDisclosureContext.Provider>
            ))}
          </div>
        ) : null}
        {toolCall.logs?.length ? <Terminal title={toolCall.name} output={toolCall.logs.join('\n')} /> : null}
        <ToolCallDetailPayloads detailsId={detailsId} toolCall={toolCall} hasInput={hasInput} segmentKey={segmentKey} />
      </ToolContent>
    </Tool>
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
      <div className={styles.toolMetadata}>
        {mcpServer ? (
          <div>
            MCP <b className={styles.metadataStrong}>{mcpServer}</b> {uiText('components.tool.788048')} <b className={styles.metadataStrong}>{mcpTool}</b>
          </div>
        ) : (
          <div>
            {uiText('components.tool.d4dfd0')} <b className={styles.metadataStrong}>{toolCall.name}</b>
          </div>
        )}
        {toolCall.acpKind ? (
          <div className={styles.metadataType}>
            {uiText('components.acp.type.f4ac3b')} {toolCall.acpKind}
          </div>
        ) : null}
        {toolCall.acpKind ? (
          // The ACP-specific note only makes sense for an actual ACP tool call.
          <div className={styles.metadataNote}>{uiText('components.the.acp.provider.did.not.send.arguments.for.this.811088')}</div>
        ) : (
          // A local tool (files/terminal/MCP) that takes no arguments is normal —
          // do not imply an ACP error; just note there were no arguments.
          <div className={styles.metadataNote}>{uiText('components.this.tool.was.called.without.arguments.9f2b71')}</div>
        )}
      </div>
    </CommentSelectableContent>
  );
}

function ReasoningPart({ text, segmentKey, isActive }: { text: string; segmentKey: string; isActive?: boolean }) {
  const [open, setOpen] = useExecutionDisclosure(Boolean(isActive));
  const displayText = text || uiText('components.no.reasoning.details.632ad2');
  return (
    <Reasoning isStreaming={Boolean(isActive)} open={isActive ? true : open} onOpenChange={setOpen}>
      <ReasoningTrigger title={uiText('components.reasoning.b25905')} thinkingLabel={uiText('chat.thinking.active')} />
      <ReasoningContent>
        <CommentSelectableContent source={displayText} segmentKey={segmentKey}>
          <div dir="auto">{displayText}</div>
        </CommentSelectableContent>
      </ReasoningContent>
    </Reasoning>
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
export function AgentMsgPartsList({ parts, compact = true, isStreaming = false }: { parts: AgentMsgPart[]; compact?: boolean; isStreaming?: boolean }) {
  if (parts.length === 0) return null;
  return <OrderedParts parts={parts} compact={compact} isStreaming={isStreaming} />;
}
