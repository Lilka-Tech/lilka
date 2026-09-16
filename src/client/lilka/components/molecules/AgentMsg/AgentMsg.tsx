import { createContext, memo, type ReactNode, useContext, useId, useMemo, useState } from 'react';
import type { Components } from 'react-markdown';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { AcpUserPromptCard } from '@/client/lilka/components/molecules/AcpUserPromptCard/index';
import { ConversationProgressContext } from '@/client/lilka/contexts/ConversationProgressContext';
import { conversationReadabilityStyle, useConversationReadability } from '@/client/lilka/contexts/ConversationReadabilityContext';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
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
  ExecutionDisclosureContext,
  ExecutionDisclosureDefaultContext,
  ExecutionDisclosureKeysContext,
  ExecutionPresentation,
  partDisclosureId,
  partitionExecutionParts,
  ToolPresentationSecretsContext,
  useExecutionDisclosure,
} from './ExecutionPresentation';
import { GenerationMetricsView } from './GenerationMetricsView';
import { ToolPayloadInspector } from './ToolPayloadInspector';

export type { AgentMsgPart, AgentMsgToolCall } from './AgentMsg.helpers';

/**
 * Lets a host feature (features/chat) inject a "comment on this response" wrapper
 * around a rendered agent response without AgentMsg importing feature code
 * (forbidden by the atoms/molecules layering rule). The feature provides a render
 * function that wraps the response body given its markdown source; when null,
 * commenting is disabled (e.g. streaming responses or non-conversation contexts).
 */
export type ResponseCommentWrapper = (args: { source: string; children: ReactNode }) => ReactNode;
export const MessageCommentContext = createContext<ResponseCommentWrapper | null>(null);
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
  projectId?: string | null;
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
  executionStatus,
  executionError,
  compact = false,
  groupByAgent = false,
  hideIdentity = false,
  isStreaming = false,
  awaitingUserPrompt = false,
  awaitingToolCallId,
  progress,
  projectId,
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
        ? { ...part, toolCall: { ...part.toolCall, awaitingConfirmation: true } }
        : part,
    );
  }, [parts, displayBody, tools, awaitingUserPrompt, awaitingToolCallId]);
  const displayAgentName = agentName.trim() || uiText('components.agent.354b2d');

  const toolInputKey = JSON.stringify(renderParts.flatMap((part) => (part.type === 'tool-call' ? [part.toolCall.input] : [])));
  const presentationSecrets = useMemo(() => collectPresentationSecrets(toolInputKey), [toolInputKey]);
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
          awaitingUserPrompt={awaitingUserPrompt}
          tools={tools}
          activityDisclosureKey={activityDisclosureKey}
        />
      </ActivitySummaryContext.Provider>
    );
  const content = (
    <>
      <ConversationProgressContext.Provider value={progress}>
        <ToolPresentationSecretsContext.Provider value={presentationSecrets}>
          <ExecutionDisclosureKeysContext.Provider value={disclosureKeys}>
            <ExecutionPresentation
              projectId={projectId}
              executionKey={executionKey}
              status={executionStatus}
              duration={duration}
              error={executionError}
              parts={renderParts}
              streaming={isStreaming}
              awaitingUserPrompt={awaitingUserPrompt}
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
    </>
  );

  if (hideIdentity) {
    return (
      <article aria-label={uiText('components.assistant.response.bb6c47')} style={{ ...readability, minWidth: 0, maxWidth: '100%' }}>
        <div style={{ minWidth: 0, maxWidth: '100%' }}>{content}</div>
      </article>
    );
  }

  return (
    <article
      aria-label={uiText('components.response.from.ba1989', { value0: displayAgentName })}
      style={{ ...readability, display: 'flex', gap: 12, minWidth: 0, maxWidth: '100%' }}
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
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4, minWidth: 0 }}>
          <span
            style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600, fontSize: 12.5 }}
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
  const meaningfulParts = parts?.filter((part) => {
    if (part.type === 'tool-call' || part.type === 'activity' || part.type === 'acp-user-prompt') return true;
    return part.text.trim().length > 0;
  });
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
}: {
  parts: AgentMsgPart[];
  compact: boolean;
  markdownComponents: Components;
  isStreaming: boolean;
  awaitingUserPrompt?: boolean;
  tools?: AgentMsgToolCall[];
  activityDisclosureKey?: string;
}) {
  const disclosureKeys = useContext(ExecutionDisclosureKeysContext);
  const inheritedDisclosureKey = useContext(ExecutionDisclosureContext);
  const { activityParts, foregroundParts } = partitionExecutionParts(parts);
  const { phase, toolName } = deriveStreamingPhase(disclosureKeys ? [...disclosureKeys.keys()] : parts, tools ?? [], awaitingUserPrompt);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--lk-chat-activity-gap, 8px)', minWidth: 0 }}>
      {activityParts.length > 0 && (
        <ExecutionDisclosureContext.Provider value={activityDisclosureKey}>
          <ExecutionDisclosureDefaultContext.Provider value={isStreaming}>
            <ExecutionActivityDropdown parts={activityParts} compact={compact} markdownComponents={markdownComponents} isStreaming={isStreaming} />
          </ExecutionDisclosureDefaultContext.Provider>
        </ExecutionDisclosureContext.Provider>
      )}
      {foregroundParts.map((part, index) => (
        <ExecutionDisclosureContext.Provider
          key={partDisclosureId(part, index)}
          value={disclosureKeys?.get(part) ?? (inheritedDisclosureKey ? `${inheritedDisclosureKey}:${partDisclosureId(part, index)}` : undefined)}
        >
          <PartView
            part={part}
            compact={compact}
            markdownComponents={markdownComponents}
            isStreaming={isStreaming && index === foregroundParts.length - 1 && part.type === 'text'}
          />
        </ExecutionDisclosureContext.Provider>
      ))}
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
      <div style={{ display: 'flex', gap: 10, width: 'max-content', maxWidth: groups.length === 1 ? '100%' : undefined }}>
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
}: {
  parts: AgentMsgPart[];
  compact: boolean;
  markdownComponents: Components;
  isStreaming: boolean;
}) {
  const detailsId = useId();
  const [open, setOpen] = useExecutionDisclosure(isStreaming);
  const [hovered, setHovered] = useState(false);
  // The key this activity dropdown was given; child parts get their own derived
  // keys so each tool/reasoning toggles independently (not with the whole group).
  const activityKey = useContext(ExecutionDisclosureContext);
  const progress = useContext(ConversationProgressContext);
  const projectId = progress?.projectId ?? null;
  const behaviors = trpc.systemBehaviorRouter.querySystemBehaviors.useQuery(projectId ? { projectId } : undefined, { staleTime: 60_000 });
  const behavior = behaviors.data?.find((item) => item.key === 'streaming-status');
  const mode = behavior?.prompts?.mode === 'fixed' ? 'fixed' : 'agent';
  // The header always shows a short activity summary — never a phase phrase, so a
  // raw tool name/command can never leak into it. Source: the persisted AI
  // summary (agent mode, when available), otherwise the configured "activity
  // summary" preset (or its default).
  const summaryPresets = resolveStreamingStatusPhrases(
    'generating',
    behavior?.prompts?.activitySummary ? { generating: behavior.prompts.activitySummary } : undefined,
  );
  const persistedSummary = useContext(ActivitySummaryContext);
  const phrase = ((mode === 'agent' ? persistedSummary?.trim() : '') || summaryPresets[0]) ?? uiText('components.activity.c1076f');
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
          // Integrated, box-less trigger that reads like a caption in the text
          // flow (Codex-style), revealing affordance on hover/focus.
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          maxWidth: '100%',
          border: 0,
          borderRadius: 6,
          background: hovered || open ? 'var(--lk-surface-hover, color-mix(in oklab, var(--lk-fg) 6%, transparent))' : 'transparent',
          color: 'var(--lk-fg-3)',
          padding: '2px 6px',
          margin: '0 -6px',
          textAlign: 'left',
          cursor: 'pointer',
          fontFamily: 'var(--lk-ff)',
          fontSize: 12,
          fontWeight: 500,
          transition: 'background 0.12s, color 0.12s',
        }}
        aria-expanded={open}
        aria-controls={detailsId}
        aria-label={uiText('components.execution.activity.dropdown.a7e2c1', {
          value0: open ? uiText('components.hide.4f5841') : uiText('components.show.906dc6'),
        })}
      >
        <span style={{ color: 'var(--lk-fg-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{phrase}</span>
        <Icon
          name="Chev"
          size="sm"
          style={{
            flexShrink: 0,
            opacity: hovered || open ? 0.8 : 0.45,
            transform: open ? 'rotate(180deg)' : 'none',
            transition: 'transform 0.12s, opacity 0.12s',
          }}
        />
      </button>
      {open && (
        <div
          id={detailsId}
          style={{
            // Threaded, indented flow (a slim accent rail) instead of a bordered
            // card, so the details read as part of the generated text.
            marginTop: 4,
            paddingLeft: 12,
            borderLeft: '2px solid var(--lk-border)',
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--lk-chat-activity-gap, 8px)',
            minWidth: 0,
          }}
        >
          {parts.map((part, index) => {
            const partKey = activityKey ? `${activityKey}:${partDisclosureId(part, index)}` : undefined;
            return (
              <ExecutionDisclosureContext.Provider key={partDisclosureId(part, index)} value={partKey}>
                <ExecutionDisclosureDefaultContext.Provider value={false}>
                  <PartView
                    part={part}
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
  compact,
  markdownComponents,
  isStreaming,
  embedded = false,
}: {
  part: AgentMsgPart;
  compact: boolean;
  markdownComponents: Components;
  isStreaming?: boolean;
  embedded?: boolean;
}) {
  if (part.type === 'tool-call') return <ToolCallPart toolCall={part.toolCall} embedded={embedded} />;
  if (part.type === 'activity') return <ActivityPart activity={part.activity} />;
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
          style={{ border: '1px solid var(--lk-border)', borderRadius: 8, padding: 10, fontSize: 12 }}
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
  if (part.type === 'reasoning') return <ReasoningPart text={part.text} isActive={part.isActive} embedded={embedded} />;
  return <ResponsePart text={part.text} compact={compact} markdownComponents={markdownComponents} isStreaming={isStreaming} />;
}

function ActivityPart({ activity }: { activity: Extract<AgentMsgPart, { type: 'activity' }>['activity'] }) {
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
    <div style={{ border: '1px solid var(--lk-border)', borderRadius: 8, padding: '9px 10px', background: 'var(--lk-bg-2)', fontSize: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 650 }}>
        <Icon name="Minimize" size="sm" />
        <span>{uiText('components.context.compression.22aec2')}</span>
        <span style={{ color: activity.status === 'error' ? 'var(--lk-err)' : 'var(--lk-fg-3)', fontWeight: 400 }}>· {statusLabel}</span>
      </div>
      <div style={{ marginTop: 4, color: 'var(--lk-fg-3)', lineHeight: 1.45 }}>{detail}</div>
      {activity.status === 'done' && activity.summary && (
        <details style={{ marginTop: 8 }}>
          <summary style={{ cursor: 'pointer', color: 'var(--lk-fg-2)', fontWeight: 600 }}>
            {activity.fallbackUsed ? uiText('components.fallback.context.used.174808') : uiText('components.context.summarized.by.the.model.88a33c')}
          </summary>
          <pre style={{ margin: '8px 0 0', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: 'var(--lk-fg-2)', font: 'inherit' }}>
            {activity.summary}
          </pre>
        </details>
      )}
    </div>
  );
}

function splitAtLastNewline(text: string): [string, string] {
  const lastNl = text.lastIndexOf('\n');
  if (lastNl === -1) return ['', text];
  return [text.slice(0, lastNl), text.slice(lastNl + 1)];
}

const MemoizedMarkdown = memo(function MemoizedMarkdown({ content, components }: { content: string; components: Components }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
      {content}
    </ReactMarkdown>
  );
});

function ResponsePart({
  text,
  compact,
  markdownComponents,
  isStreaming,
}: {
  text: string;
  compact: boolean;
  markdownComponents: Components;
  isStreaming?: boolean;
}) {
  const commentWrapper = useContext(MessageCommentContext);
  const displayText = stripInlineReasoningTags(text).trim();
  const [completedText, activeLine] = useMemo(() => (isStreaming ? splitAtLastNewline(displayText) : [displayText, '']), [displayText, isStreaming]);
  if (!displayText) {
    return <span style={{ color: 'var(--lk-fg-3)' }}>{uiText('components.response.has.no.visible.text.b15d0b')}</span>;
  }
  const body = (
    <div
      style={{
        fontSize: `calc(${compact ? 12 : 13.5}px * var(--lk-chat-font-scale, 1))`,
        lineHeight: 1.7,
        color: 'var(--lk-fg)',
        minWidth: 0,
        maxWidth: '100%',
        overflowWrap: 'anywhere',
      }}
      dir="auto"
    >
      {isStreaming ? (
        <>
          {completedText && <MemoizedMarkdown content={completedText} components={markdownComponents} />}
          {activeLine && (
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
              {activeLine}
            </ReactMarkdown>
          )}
        </>
      ) : (
        <MemoizedMarkdown content={displayText} components={markdownComponents} />
      )}
    </div>
  );
  // Commenting is only offered on finalized responses (wrapper is null while streaming).
  if (!commentWrapper || isStreaming) return body;
  return <>{commentWrapper({ source: displayText, children: body })}</>;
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
function friendlyToolName(toolCall: AgentMsgToolCall): string {
  const rawName = toolCall.name.trim();
  const kind = (toolCall.acpKind ?? '').trim().toLowerCase();
  const looksLikeCommand = /[\s/]/.test(rawName) && (rawName.includes('&&') || rawName.includes('|') || rawName.split(/\s+/).length > 1);

  if (kind === 'execute' || kind === 'command' || kind === 'shell' || rawName === 'shell' || rawName === 'run_terminal_cmd' || rawName === 'bash') {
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
  if (rawName && !looksLikeCommand && rawName.length <= 40) return titleCaseToolWord(rawName);
  return uiText('components.tool.agent.tool.5c6d7e');
}

function ToolCallPart({ toolCall: rawToolCall, embedded = false }: { toolCall: AgentMsgToolCall; embedded?: boolean }) {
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
  const [open, setOpen] = useExecutionDisclosure();
  const [htmlOpen, setHtmlOpen] = useState(false);
  const durationMs = toolCall.startedAt && toolCall.completedAt ? Date.parse(toolCall.completedAt) - Date.parse(toolCall.startedAt) : undefined;
  const durationLabel =
    durationMs !== undefined && Number.isFinite(durationMs) && durationMs >= 0
      ? `${(durationMs / 1000).toFixed(2)} s`
      : uiText('components.time.unavailable.3a9201');
  const failure = describeToolFailure(toolCall);
  const status = describeToolStatus(toolCall, failure);
  const toolName = toolCall.name.trim() || uiText('components.tool.5918c9');
  const tone = failure ? 'var(--lk-err)' : toolCall.status === 'done' || toolCall.out ? 'var(--lk-ok)' : 'var(--lk-info)';
  const htmlRender = useMemo(() => parseHtmlRenderMarker(toolCall.out), [toolCall.out]);
  const hasInput = hasMeaningfulToolPayload(toolCall.input);
  if (embedded) {
    const embeddedName = friendlyToolName(toolCall);
    return (
      <div style={{ minWidth: 0 }} data-tool-call-id={toolCall.id}>
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls={detailsId}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            maxWidth: '100%',
            border: 0,
            background: 'transparent',
            padding: 0,
            margin: 0,
            textAlign: 'left',
            cursor: 'pointer',
            fontFamily: 'var(--lk-ff)',
            fontSize: 12,
            color: 'var(--lk-fg-2)',
          }}
          aria-label={uiText('components.details.for.tool.18d80c', {
            value0: open ? uiText('components.hide.4f5841') : uiText('components.show.906dc6'),
            value1: embeddedName,
          })}
        >
          <Icon name={failure ? 'Flag' : 'Tool'} size="sm" style={{ flexShrink: 0, color: tone }} />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={toolCall.name}>
            {embeddedName}
          </span>
          <span style={{ color: failure ? 'var(--lk-err)' : 'var(--lk-fg-3)', whiteSpace: 'nowrap', flexShrink: 0, fontSize: 11 }}>· {status}</span>
          <Icon name="Chev" size="sm" style={{ flexShrink: 0, opacity: 0.5, transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.12s' }} />
        </button>
        {failure && (
          <div style={{ marginTop: 6 }}>
            <ToolRecoveryPanel failure={failure} />
          </div>
        )}
        {open && (
          <div id={detailsId} style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
            {hasInput ? <ToolPayloadInspector label={uiText('components.input.73f831')} value={toolCall.input} /> : <AcpToolMetadata toolCall={toolCall} />}
            {toolCall.out && <ToolPayloadInspector label={uiText('components.output.70db5e')} value={toolCall.out} />}
          </div>
        )}
      </div>
    );
  }
  return (
    <div
      style={{
        border: `1px solid ${failure ? 'color-mix(in oklab, var(--lk-err) 35%, var(--lk-border))' : 'var(--lk-border)'}`,
        background: failure ? 'var(--lk-err-soft)' : 'var(--lk-bg-2)',
        borderRadius: 6,
        fontFamily: 'var(--lk-ff-mono)',
        fontSize: 11,
        overflow: 'hidden',
      }}
    >
      <button
        type="button"
        onClick={() => setOpen(!open)}
        style={{
          width: '100%',
          border: 0,
          background: 'transparent',
          color: 'var(--lk-fg-2)',
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '6px 8px',
          textAlign: 'left',
          cursor: 'pointer',
          fontFamily: 'inherit',
          fontSize: 11,
          minHeight: 44,
        }}
        aria-expanded={open}
        aria-controls={detailsId}
        data-tool-error={Boolean(failure)}
        data-tool-call-id={toolCall.id}
        aria-label={uiText('components.details.for.tool.18d80c', {
          value0: open ? uiText('components.hide.4f5841') : uiText('components.show.906dc6'),
          value1: toolName,
        })}
      >
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            minWidth: 0,
            color: tone,
            flex: '1 1 auto',
          }}
        >
          <Icon name={failure ? 'Flag' : 'Tool'} size="sm" />
          <b style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={toolName}>
            {toolName}
          </b>
        </span>
        <span style={{ color: failure ? 'var(--lk-err)' : 'var(--lk-fg-3)', fontFamily: 'var(--lk-ff)', whiteSpace: 'nowrap', flexShrink: 0 }}>{status}</span>
        <Icon name="Chev" size="sm" style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.12s', flexShrink: 0 }} />
      </button>
      <div style={{ padding: '0 8px 6px', display: 'flex', flexWrap: 'wrap', gap: 8, color: 'var(--lk-fg-3)' }}>
        <span title={uiText('components.interval.between.the.recorded.start.and.completion.events.of.d2fc0b')}>{durationLabel}</span>
        {toolCall.id && (
          <span title={toolCall.id}>
            {uiText('components.call.3d035d')} {toolCall.id.slice(0, 8)}
          </span>
        )}
      </div>
      {open && htmlRender && (
        <details open={htmlOpen} onToggle={(event) => setHtmlOpen(event.currentTarget.open)} style={{ borderTop: '1px solid var(--lk-border)' }}>
          <summary
            style={{
              padding: '6px 8px',
              fontSize: 11,
              color: 'var(--lk-fg-3)',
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
      {open && (
        <div id={detailsId} style={{ borderTop: '1px solid var(--lk-border)', padding: 8, display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
          {failure && <ToolRecoveryPanel failure={failure} />}
          {hasInput ? <ToolPayloadInspector label={uiText('components.input.73f831')} value={toolCall.input} /> : <AcpToolMetadata toolCall={toolCall} />}
          {toolCall.out && <ToolPayloadInspector label={uiText('components.output.70db5e')} value={toolCall.out} />}
        </div>
      )}
    </div>
  );
}

function ToolRecoveryPanel({ failure }: { failure: ToolFailure }) {
  return (
    <div
      style={{
        border: '1px solid color-mix(in oklab, var(--lk-err) 30%, var(--lk-border))',
        background: 'var(--lk-panel)',
        borderRadius: 6,
        padding: 8,
        color: 'var(--lk-fg-2)',
        fontFamily: 'var(--lk-ff)',
        fontSize: 11.5,
        lineHeight: 1.45,
        minWidth: 0,
      }}
      role="status"
    >
      <div style={{ color: 'var(--lk-fg)', fontWeight: 650, marginBottom: 4 }}>{uiText('components.the.tool.failed.30bb17')}</div>
      <div style={{ overflowWrap: 'anywhere' }}>{failure.what}</div>
      <div style={{ marginTop: 4, overflowWrap: 'anywhere' }}>{failure.why}</div>
      <div style={{ marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        <button type="button" className="lk-btn lk-sm" onClick={() => navigateWorkspace('/logs')} style={{ minHeight: 44 }}>
          <Icon name="File" size="sm" /> {uiText('components.open.logs.338dca')}
        </button>
        <button type="button" className="lk-btn lk-ghost lk-sm" onClick={() => navigateWorkspace('/agents')} style={{ minHeight: 44 }}>
          <Icon name="Settings" size="sm" /> {uiText('components.open.settings.a6fc79')}
        </button>
      </div>
      <div style={{ marginTop: 6, color: 'var(--lk-fg-3)', overflowWrap: 'anywhere' }}>{failure.next}</div>
    </div>
  );
}

function hasMeaningfulToolPayload(value: string): boolean {
  const normalized = value.trim();
  return normalized !== '' && normalized !== '{}' && normalized !== 'null' && normalized !== 'undefined';
}

function AcpToolMetadata({ toolCall }: { toolCall: AgentMsgToolCall }) {
  const [mcpServer, mcpTool] = toolCall.name.includes('/') ? toolCall.name.split('/', 2) : [null, toolCall.name];
  return (
    <div style={{ color: 'var(--lk-fg-3)', fontFamily: 'var(--lk-ff)', fontSize: 11.5, lineHeight: 1.45 }}>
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
      <div style={{ marginTop: 6 }}>{uiText('components.the.acp.provider.did.not.send.arguments.for.this.811088')}</div>
    </div>
  );
}

function ReasoningPart({ text, isActive, embedded = false }: { text: string; isActive?: boolean; embedded?: boolean }) {
  const detailsId = useId();
  const [open, setOpen] = useExecutionDisclosure();
  if (embedded) {
    return (
      <div style={{ minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, color: 'var(--lk-fg-3)', marginBottom: 3 }}>
          <Icon name="Brain" size="sm" aria-label={uiText('components.reasoning.b25905')} style={{ flexShrink: 0, opacity: 0.8 }} />
          {isActive ? <span style={{ fontSize: 10.5 }}>{uiText('components.in.progress.83fcae')}</span> : null}
        </div>
        <div
          style={{
            whiteSpace: 'pre-wrap',
            overflowWrap: 'anywhere',
            wordBreak: 'break-word',
            fontSize: 12,
            lineHeight: 1.55,
            color: 'var(--lk-fg-3)',
          }}
          dir="auto"
          aria-live={isActive ? 'polite' : undefined}
        >
          {text || uiText('components.no.reasoning.details.632ad2')}
        </div>
      </div>
    );
  }
  return (
    <div style={{ border: '1px solid var(--lk-border)', borderRadius: 6, background: 'var(--lk-bg-2)' }}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="lk-btn lk-ghost lk-sm"
        style={{ width: '100%', justifyContent: 'flex-start', fontSize: 11, color: 'var(--lk-fg-3)', minHeight: 44 }}
        aria-expanded={open}
        aria-controls={detailsId}
        aria-label={uiText('components.reasoning.block.b2406d', {
          value0: open ? uiText('components.hide.4f5841') : uiText('components.show.906dc6'),
          value1: isActive ? uiText('components.in.progress.83fcae') : '',
        })}
      >
        <Icon name="Sparkles" size="sm" />

        {uiText('components.reasoning.b25905')}
        {isActive ? uiText('components.in.progress.83fcae') : ''}
        <span style={{ flex: 1 }} />
        <Icon name="Chev" size="sm" style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.12s' }} />
      </button>
      {open && (
        <pre
          id={detailsId}
          style={{
            margin: 0,
            padding: 8,
            maxHeight: 220,
            overflowY: 'auto',
            whiteSpace: 'pre-wrap',
            overflowWrap: 'anywhere',
            wordBreak: 'break-word',
            fontSize: 11,
            color: 'var(--lk-fg-2)',
          }}
          dir="auto"
          aria-live={isActive ? 'polite' : undefined}
        >
          {text || uiText('components.no.reasoning.details.632ad2')}
        </pre>
      )}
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
  if (part.type === 'acp-user-prompt') return undefined;
  return part.agentName;
}

interface ToolFailure {
  label: string;
  what: string;
  why: string;
  next: string;
}

function describeToolStatus(toolCall: AgentMsgToolCall, failure: ToolFailure | null): string {
  if (toolCall.awaitingConfirmation) return uiText('components.awaiting.confirmation.d1ce0a');
  if (failure) return failure.label;
  if (toolCall.status === 'done') return uiText('components.completed.8fb556');
  if (toolCall.status === 'running') return uiText('components.running.c0947f');
  if (toolCall.out) return uiText('components.completed.8fb556');
  return uiText('components.running.c0947f');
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

function navigateWorkspace(path: string): void {
  if (typeof window === 'undefined') return;
  window.location.assign(path);
}

/** Renders ordered agent parts (text, reasoning, tool calls) without the full bubble chrome. */
export function AgentMsgPartsList({ parts, compact = true }: { parts: AgentMsgPart[]; compact?: boolean }) {
  const markdownComponents = useMemo(() => buildMarkdownComponents(compact), [compact]);
  if (parts.length === 0) return null;
  return <OrderedParts parts={parts} compact={compact} markdownComponents={markdownComponents} isStreaming={false} />;
}
