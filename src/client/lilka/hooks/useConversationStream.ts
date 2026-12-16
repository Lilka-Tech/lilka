import { useCallback, useEffect, useRef, useState } from 'react';
import type { AcpUserPromptAnswer, AcpUserPromptOutcome, AcpUserPromptState } from '@/client/lilka/components/molecules/AcpUserPromptCard/index';
import { goalErrorMessage, parseGoalSlashCommand } from '@/client/lilka/features/chat/goalCommand';
import { projectSyncOrchestrator } from '@/client/lilka/features/projects/sync/ProjectSyncOrchestrator';
import { sharedGenerationActivity } from '@/client/lilka/hooks/useSharedGenerationActivity';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc, trpcClient } from '@/client/lilka/service';
import { advanceConversationProgress, type ConversationProgress } from '@/client/lilka/utils/conversation-progress';
import { extractStructuredToolErrorMessage, inferToolOutputStatus } from '@/client/lilka/utils/infer-tool-output-status';
import { waitForPendingStartCancellation } from '@/client/lilka/utils/pending-start-cancellation';
import {
  createStreamUiState,
  deferStreamUiPresentation,
  parseStreamUiEvent,
  reduceParsedStreamUiEvent,
  resetStreamUiState,
  type StreamUiPart,
  type StreamUiToolCall,
} from '@/client/lilka/utils/stream-event-state';
import { admitStreamPresentationEvent, logicalPayloadUpperBytes, resetStreamPresentationBudget } from '@/client/lilka/utils/stream-presentation-budget';
import { StreamSourceReconciler } from '@/client/lilka/utils/stream-source-reconciliation';
import { createStreamUpdateScheduler } from '@/client/lilka/utils/stream-update-scheduler';
import type { ConversationMessageInput } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import type { ConversationStreamAttachmentInput, WorkspaceContextInput } from '@/server/lilka/messages/inbound/dtos/message.dto';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import type { ConversationContextCheckpoint } from '@/server/shared/types/message-generation.type';
import type { AgentMsgPart, AgentMsgProps, AgentMsgToolCall } from '../components/molecules/AgentMsg/AgentMsg';
import { type ConversationReplayPage, startConversationJournalReplay } from './conversation-journal-replay';
import {
  extractStreamErrorMessage,
  formatStreamRecoveryMessage,
  formatStructuredInterruptionMessage,
  isAutoResumableInterruptionCode,
} from './conversation-stream-errors';
import { useConversationDeliveryRefresh } from './useConversationDeliveryRefresh';
import { type ConversationHistoryNavigation, useConversationHistoryWindow } from './useConversationHistoryWindow';
import { useResidentPayloadLease } from './useResidentPayloadLease';

/**
 * Max automatic resume attempts per interrupted run before falling back to the
 * manual "Resend" control. Keeps a crash-loop from re-sending forever.
 */
const MAX_AUTO_RESUME_ATTEMPTS = 2;
/** Backoff before an automatic resume, giving the restarted service time to settle. */
const AUTO_RESUME_BACKOFF_MS = 750;

type GoalControlAction = 'pause' | 'resume' | 'stop' | 'complete' | 'clear';

async function handleGoalSlashCommand(
  input: string,
  conversationId: string,
  invalidateGoal: () => Promise<unknown>,
  setError: (error: Error | null) => void,
): Promise<boolean> {
  const command = parseGoalSlashCommand(input);
  if (!command || command.kind === 'start') return false;
  try {
    if (command.kind === 'control') await applyGoalControl(command.action, conversationId);
    await invalidateGoal();
  } catch (cause) {
    setError(new Error(goalErrorMessage(extractStreamErrorMessage(cause))));
  }
  return true;
}

async function applyGoalControl(action: GoalControlAction, conversationId: string): Promise<void> {
  if (action === 'clear') {
    await trpcClient.goalRouter.clearGoal.mutate({ conversationId });
    return;
  }
  await trpcClient.goalRouter.updateGoalStatus.mutate({ conversationId, status: goalStatusForAction(action) });
}

function goalStatusForAction(action: Exclude<GoalControlAction, 'clear'>): 'paused' | 'active' | 'stopped' | 'completed' {
  if (action === 'pause') return 'paused';
  if (action === 'resume') return 'active';
  if (action === 'stop') return 'stopped';
  return 'completed';
}

export type ConversationMessage = ConversationMessageInput;

export interface ProviderFallbackEvent {
  from: string;
  to: string;
  providerType: 'model' | 'acp';
  reason?: string;
  hadToolActivity?: boolean;
}

export interface ConversationStreamingState {
  progress?: ConversationProgress;
  recoveringFromJournal?: boolean;
  runId?: string;
  /** Accumulated assistant text (token-by-token). */
  text: string;
  /** Tool calls emitted so far, normalized to chat-display shape. */
  toolCalls: AgentMsgToolCall[];
  /** Ordered render parts, preserving text/tool/reasoning sequence. */
  parts: AgentMsgPart[];
  /** Runtime agency step progress emitted by the task executor. */
  agencySteps: ConversationAgencyStep[];
  /** Provider fallback events that occurred during generation. */
  fallbackEvents: ProviderFallbackEvent[];
  contextCheckpoints: ConversationContextCheckpoint[];
  acpUserPrompt?: AcpUserPromptState | null;
  /** Live subagent streams (subagent↔parent dialogue), keyed by subagentId. */
  subagents: import('@/client/lilka/utils/stream-event-state').StreamUiSubagent[];
  /** Final usage metrics. */
  usage?: AgentMsgProps['usage'];
}

export interface ConversationAgencyStep {
  id: string;
  name: string;
  status: 'queued' | 'run' | 'done' | 'error';
  attempt?: number;
  maxRetries?: number;
  passed?: boolean;
  feedback?: string;
}

export interface QueuedConversationMessage {
  id: string;
  userPrompt: string;
  attachments?: ConversationStreamAttachmentInput[];
  commandId?: string;
  commandOrigin?: 'harness' | 'acp-native';
  commandName?: string;
}

export type ConversationCommandInvocation = { commandId?: string; commandOrigin: 'harness' | 'acp-native'; commandName: string };

export function resolveConversationGenerationCancelTarget(input: {
  subscriptionRunId?: string;
  activeRun?: { runId: string; status: string } | null;
  /** When true, do not chase a local subscription id after the server reports no active run. */
  trustServerActiveState?: boolean;
}): { runId: string } | null {
  const active = input.activeRun;
  if (active && (active.status === 'pending' || active.status === 'running')) {
    return { runId: active.runId };
  }
  if (input.trustServerActiveState && input.activeRun === null) return null;
  if (input.subscriptionRunId) return { runId: input.subscriptionRunId };
  return null;
}

export function isStaleConversationGenerationRunError(message: string): boolean {
  const normalized = message.toLowerCase();
  return normalized.includes('conversation generation run not found') || normalized.includes('geração não está mais ativa');
}

export function isConversationGenerationResumable(input: {
  isGenerating: boolean;
  isLoading?: boolean;
  queuedCount?: number;
  latestRun?: { status?: string; executorKind?: string } | null;
  messages: Array<Pick<ConversationMessage, 'id' | 'role' | 'lifecycleStatus' | 'contextExclusionReason'>>;
}): boolean {
  if (input.isGenerating || input.isLoading || (input.queuedCount ?? 0) > 0) return false;
  if (input.latestRun?.executorKind === 'closed') return false;
  const visible = input.messages.filter(
    (message) =>
      !String(message.id ?? '').startsWith('pending-') &&
      message.contextExclusionReason !== 'superseded_by_continuation' &&
      message.contextExclusionReason !== 'superseded_by_revision',
  );
  const lastMessage = visible.at(-1);
  if (lastMessage) {
    if (lastMessage.role === MessageRole.ASSISTANT) {
      if (lastMessage.lifecycleStatus === 'completed') return false;
      if (lastMessage.lifecycleStatus === 'cancelled' || lastMessage.lifecycleStatus === 'failed') return true;
    }
    if (lastMessage.role === MessageRole.USER) return true;
  }
  if (visible.length > 0 && (input.latestRun?.status === 'cancelled' || input.latestRun?.status === 'error')) {
    return true;
  }
  return false;
}

export function updateQueuedConversationMessage(messages: QueuedConversationMessage[], id: string, userPrompt: string): QueuedConversationMessage[] {
  return messages.map((message) => (message.id === id ? { ...message, userPrompt } : message));
}

export function removeQueuedConversationMessage(messages: QueuedConversationMessage[], id: string): QueuedConversationMessage[] {
  return messages.filter((message) => message.id !== id);
}

export function prioritizeQueuedConversationMessage(messages: QueuedConversationMessage[], id: string): QueuedConversationMessage[] {
  const selected = messages.find((message) => message.id === id);
  return selected ? [selected, ...messages.filter((message) => message.id !== id)] : messages;
}

export interface UseConversationStreamOptions {
  /** Conversation aggregate id (from `conversationRouter`). */
  conversationId: string;
  /**
   * Optional agent override for agent-kind conversations. The conversation row
   * remains the history container; this controls which assistant answers now.
   */
  agentId?: string;
  /** Known project from the opening surface; avoids waiting for the detail query before first send. */
  projectId?: string | null;
  /** Reuse a server-side warm ACP session for faster time-to-first-token. */
  warmSessionId?: string | null;
  /** Legacy prop kept optional for older call sites; conversation streams do not use it. */
  taskId?: string;
  /** Workspace context sent to the model and used as default cwd for workspace tools. */
  context?: WorkspaceContextInput;
  /** When false, the hook keeps server-side generation state but pauses live UI attachment. */
  surfaceActive?: boolean;
}

export interface UseConversationStreamReturn {
  /** Persisted messages from the conversation aggregate. */
  messages: ConversationMessage[];
  historyNavigation: ConversationHistoryNavigation;
  contextCheckpoints: ConversationContextCheckpoint[];
  /** In-flight assistant response. `null` when no stream is active. */
  streaming: ConversationStreamingState | null;
  /** True while a local subscription or server-side generation is still active. */
  isGenerating: boolean;
  /** Latest stream error (if any). Cleared on the next `send()`. */
  error: Error | null;
  /** True when the latest generation stopped or failed and can be continued without a new user message. */
  canContinue: boolean;
  /** Continues the latest interrupted/failed generation without creating a new user message. */
  continueGeneration: () => Promise<void>;
  /** Replays the last explicitly sent prompt after a recoverable interruption. */
  resend: (() => Promise<void>) | null;
  /** Whether the conversation query is loading. */
  isLoading: boolean;
  /** Send a user prompt with optional persisted attachments (uploaded beforehand). */
  send: (
    userPrompt: string,
    attachments?: ConversationStreamAttachmentInput[],
    command?: ConversationCommandInvocation,
    options?: { editFromMessageId?: string },
  ) => Promise<void>;
  queue: (userPrompt: string, attachments?: ConversationStreamAttachmentInput[], command?: ConversationCommandInvocation) => Promise<void>;
  steer: (queuedMessageId: string) => Promise<void>;
  queuedMessages: QueuedConversationMessage[];
  updateQueuedMessage: (queuedMessageId: string, userPrompt: string) => void;
  removeQueuedMessage: (queuedMessageId: string) => void;
  queuedCount: number;
  availableAcpCommands: Array<{ name: string; description: string; inputHint?: string | null }>;
  respondToAcpUserPrompt: (input: { outcome: AcpUserPromptOutcome; answers?: AcpUserPromptAnswer[] }) => Promise<void>;
  /** Cancel the in-flight stream (no-op if nothing is streaming). */
  cancel: () => Promise<boolean>;
}

/**
 * useConversationStream — consumes `messageRouter.generateConversationStream`
 * and combines the in-flight assistant text with the persisted conversation
 * history (`conversationRouter.queryConversationById`).
 *
 * The backend owns persistence: user msg is appended when the subscription
 * starts, assistant msg when it finishes. The hook does NOT call
 * `appendMessage` itself — double-writes caused the previous duplicate bubbles
 * noted in the QA report.
 *
 * Tool-call events are displayed in-flight and persisted by the backend on the
 * final assistant message.
 */
export function useConversationStream({
  conversationId,
  agentId,
  projectId: openingProjectId,
  warmSessionId,
  context,
  surfaceActive = true,
}: UseConversationStreamOptions): UseConversationStreamReturn {
  const utils = trpc.useUtils();
  const metadata = trpc.conversationRouter.queryConversationById.useQuery({ id: conversationId }, { gcTime: 0 });
  const history = useConversationHistoryWindow(conversationId, surfaceActive, metadata.dataUpdatedAt);
  const conversation = { ...metadata, data: metadata.data ? { ...metadata.data, messages: history.messages } : undefined };

  const [streaming, setStreaming] = useState<ConversationStreamingState | null>(null);
  const [completedResponses, setCompletedResponses] = useState<ConversationMessage[]>([]);
  const [pendingUserMessage, setPendingUserMessage] = useState<ConversationMessage | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [canResend, setCanResend] = useState(false);
  const [latestRun, setLatestRun] = useState<{ status: string; executorKind?: string } | null>(null);
  const lastSentRef = useRef<{
    userPrompt: string;
    attachments?: ConversationStreamAttachmentInput[];
    command?: ConversationCommandInvocation;
  } | null>(null);
  // Tracks automatic resume attempts per interrupted run so a restart loop
  // cannot re-send forever, and so we never auto-resume the same run twice
  // concurrently from the multiple detection paths (subscribe/settle/attach).
  const autoResumeAttemptsRef = useRef(0);
  const autoResumeInFlightRef = useRef(false);
  const autoResumedRunIdsRef = useRef<Set<string>>(new Set());
  const [queuedCount, setQueuedCount] = useState(0);
  const [queuedMessages, setQueuedMessages] = useState<QueuedConversationMessage[]>([]);
  const [availableAcpCommands, setAvailableAcpCommands] = useState<Array<{ name: string; description: string; inputHint?: string | null }>>([]);
  const [hasActiveSubscription, setHasActiveSubscription] = useState(false);
  const [hasServerActiveRun, setHasServerActiveRun] = useState(false);
  const acpUserPromptRef = useRef<AcpUserPromptState | null>(null);
  const queuedMessagesRef = useRef<QueuedConversationMessage[]>([]);
  const replaceQueuedMessages = useCallback((messages: QueuedConversationMessage[]) => {
    queuedMessagesRef.current = messages;
    setQueuedMessages(messages);
    setQueuedCount(messages.length);
  }, []);

  useEffect(() => {
    if (lastSentRef.current || !conversation.data?.messages?.length) return;
    let disposed = false;
    void (async () => {
      const page =
        history.navigation.historical || history.navigation.search
          ? await trpcClient.messageRouter.queryConversationMessagesPage.query({ conversationId, limit: 10 }).catch(() => null)
          : null;
      const rows = page?.messages ?? (history.navigation.historical || history.navigation.search ? [] : (conversation.data?.messages ?? []));
      const lastUserMessage = [...rows].reverse().find((message) => message.role === MessageRole.USER);
      if (!lastUserMessage) return;
      const request = await recoverDurableConversationRequest(conversationId, lastUserMessage as unknown as ConversationMessage);
      if (!disposed && !lastSentRef.current && request) lastSentRef.current = request;
    })();
    return () => {
      disposed = true;
    };
  }, [conversationId, conversation.data?.messages, history.navigation.historical, history.navigation.search]);
  const drainingQueueRef = useRef(false);
  const sendRef = useRef<(userPrompt: string, attachments?: ConversationStreamAttachmentInput[], command?: ConversationCommandInvocation) => Promise<void>>(
    async () => {},
  );
  const subscriptionRef = useRef<{
    runId: string;
    conversationId: string;
    unsubscribe: () => void;
    resolve: () => void;
    eventIndexRef: { current: number };
  } | null>(null);
  const streamOwnerRef = useRef<symbol | null>(null);
  const pendingStartRef = useRef<{
    owner: symbol;
    conversationId: string;
    phase: 'guard' | 'request';
    cancelled: boolean;
    completion: Promise<boolean>;
    complete: (success: boolean) => void;
  } | null>(null);
  const mountedRef = useRef(true);
  const visibleConversationIdRef = useRef(conversationId);
  const projectIdRef = useRef<string | null>(openingProjectId ?? null);
  projectIdRef.current = typeof conversation.data?.projectId === 'string' ? conversation.data.projectId : (openingProjectId ?? null);
  const streamingSchedulerRef = useRef<ReturnType<typeof createStreamUpdateScheduler<ConversationStreamingState | null>> | null>(null);
  if (!streamingSchedulerRef.current) {
    streamingSchedulerRef.current = createStreamUpdateScheduler((state) => setStreaming(state ? { ...state } : null));
  }
  const throttledSetStreaming = useCallback((state: ConversationStreamingState | null | (() => ConversationStreamingState | null)) => {
    if (typeof state === 'function') streamingSchedulerRef.current?.scheduleLazy(state);
    else streamingSchedulerRef.current?.schedule(state);
  }, []);
  const replaceAcpUserPrompt = useCallback((prompt: AcpUserPromptState | null) => {
    acpUserPromptRef.current = prompt;
    setStreaming((current) => ({ ...createEmptyStreamingState(current), acpUserPrompt: prompt }));
  }, []);
  const markSubscriptionActive = useCallback(
    (active: boolean) => {
      setHasActiveSubscription(active);
      sharedGenerationActivity.hint(conversationId);
    },
    [conversationId],
  );
  const refreshServerActiveRun = useCallback(async () => {
    const active = await trpcClient.messageRouter.queryActiveConversationGeneration.query({ conversationId }).catch(() => undefined);
    if (active === undefined) return null;
    const isActive = active?.status === 'pending' || active?.status === 'running';
    setHasServerActiveRun(isActive);
    return active;
  }, [conversationId]);
  const isGenerating = streaming !== null || hasActiveSubscription || hasServerActiveRun;
  const liveAdmitted = useResidentPayloadLease(
    conversationId,
    4 * 1024 * 1024,
    surfaceActive || isGenerating || pendingUserMessage !== null || completedResponses.length > 0 || lastSentRef.current !== null,
  );
  const liveSurfaceActive = surfaceActive && liveAdmitted;
  useConversationDeliveryRefresh({
    conversationId,
    surfaceActive,
    activeGeneration: isGenerating,
    messages: conversation.data?.id === conversationId ? conversation.data.messages : undefined,
    refresh: (id) => utils.conversationRouter.queryConversationById.invalidate({ id }),
  });
  // Clears streaming state immediately and in sync with the throttled ref/rAF above,
  // so a pending animation frame can't resurrect a stale (e.g. errored-out) tool-call
  // display after settle()/reset already cleared it.
  const resetStreaming = useCallback(() => {
    streamingSchedulerRef.current?.cancel();
    setStreaming(null);
  }, []);
  const retainCompletedResponse = useCallback(
    (
      runId: string | undefined,
      state: ReturnType<typeof createStreamUiState>,
      parts: Array<{ type: string } & Record<string, unknown>>,
      status: 'completed' | 'failed' | 'cancelled',
    ) => {
      if (!runId || (!state.text.trim() && state.toolCalls.length === 0 && state.parts.length === 0)) return;
      const response: ConversationMessage = {
        id: runId as ConversationMessage['id'],
        generationRunId: runId,
        role: MessageRole.ASSISTANT,
        content: state.text,
        lifecycleStatus: status,
        streamParts: [...parts],
        usage: state.usage,
        createdAt: new Date(),
      };
      setCompletedResponses((current) => [...current.filter((message) => message.generationRunId !== runId).slice(-1), response]);
    },
    [],
  );
  useEffect(() => {
    const persistedRuns = new Set(
      conversation.data?.messages
        .filter((message) => message.role === MessageRole.ASSISTANT && message.lifecycleStatus !== 'generating' && message.lifecycleStatus !== 'accepted')
        .map((message) => message.generationRunId),
    );
    setCompletedResponses((current) => {
      const remaining = current.filter((message) => !persistedRuns.has(message.generationRunId));
      return remaining.length === current.length ? current : remaining;
    });
  }, [conversation.data?.messages]);
  const attachActiveRunRef = useRef<(() => Promise<void>) | null>(null);
  const surfaceActiveRef = useRef(liveSurfaceActive);
  useEffect(() => {
    surfaceActiveRef.current = liveSurfaceActive;
  }, [liveSurfaceActive]);
  useEffect(() => {
    if (liveSurfaceActive) return;
    const current = subscriptionRef.current;
    if (current) {
      current.unsubscribe();
      subscriptionRef.current = null;
      streamOwnerRef.current = null;
      markSubscriptionActive(false);
    }
    resetStreaming();
  }, [liveSurfaceActive, markSubscriptionActive, resetStreaming]);
  const conversationAgentId =
    conversation.data?.kind === ConversationKind.AGENT && typeof conversation.data.targetId === 'string' ? conversation.data.targetId : undefined;
  const resolvedAgentId = agentId ?? conversationAgentId;
  const warmSessionIdRef = useRef(warmSessionId ?? null);
  useEffect(() => {
    warmSessionIdRef.current = warmSessionId ?? null;
  }, [warmSessionId]);

  const initializedConversationIdRef = useRef(conversationId);
  useEffect(() => {
    // Initial state already belongs to this conversation. StrictMode replays
    // mount effects after the initial send; resetting here erased its bubble.
    if (initializedConversationIdRef.current === conversationId) return;
    initializedConversationIdRef.current = conversationId;
    if (pendingStartRef.current?.conversationId !== conversationId) pendingStartRef.current = null;
    setCompletedResponses([]);
    streamOwnerRef.current = null;
    visibleConversationIdRef.current = conversationId;
    const current = subscriptionRef.current;
    if (current?.conversationId !== conversationId) {
      current?.unsubscribe();
      current?.resolve();
      subscriptionRef.current = null;
    }
    resetStreaming();
    setPendingUserMessage(null);
    setError(null);
    setLatestRun(null);
    setAvailableAcpCommands([]);
    acpUserPromptRef.current = null;
    setHasActiveSubscription(false);
    setHasServerActiveRun(false);
    autoResumeAttemptsRef.current = 0;
    autoResumeInFlightRef.current = false;
    autoResumedRunIdsRef.current = new Set();
  }, [conversationId, resetStreaming]);

  // The generation subscription reports liveness and terminal state directly.
  // Active-run status is not polled. Delivery receipts refresh separately while
  // generation or receipt processing is active. We check server run status ONCE
  // when the conversation is (re)opened, to reattach to a generation that was
  // already in flight before this view mounted (e.g. after a reload or tab
  // switch). Steady-state liveness comes entirely from the subscription.
  useEffect(() => {
    let disposed = false;
    void (async () => {
      if (disposed) return;
      await refreshServerActiveRun();
    })();
    return () => {
      disposed = true;
    };
  }, [refreshServerActiveRun]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: These keys intentionally reset or refresh state when the owning context changes.
  useEffect(() => {
    if (!liveSurfaceActive || !hasServerActiveRun || subscriptionRef.current) return;
    void attachActiveRunRef.current?.();
  }, [liveSurfaceActive, hasServerActiveRun, conversationId]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: These keys intentionally reset or refresh state when the owning context changes.
  useEffect(() => {
    // React Activity suspends effects while another persistent project surface
    // is visible. Reactivate this guard in the same effect that discovers the
    // active run; a later mount effect would otherwise lose the first query to
    // effect-restoration ordering when returning from Harness/Cowork.
    mountedRef.current = true;
    let disposed = false;

    const attachActiveRun = async () => {
      if (!surfaceActiveRef.current || subscriptionRef.current) return;
      const activeRun = await trpcClient.messageRouter.queryActiveConversationGeneration.query({ conversationId }).catch(() => undefined);
      if (activeRun === undefined) return;
      if (!disposed && mountedRef.current && visibleConversationIdRef.current === conversationId && !subscriptionRef.current)
        setHasServerActiveRun(activeRun?.status === 'pending' || activeRun?.status === 'running');
      if (
        disposed ||
        subscriptionRef.current ||
        visibleConversationIdRef.current !== conversationId ||
        activeRun?.conversationId !== conversationId ||
        (activeRun.status !== 'pending' && activeRun.status !== 'running')
      ) {
        if (!disposed && mountedRef.current && visibleConversationIdRef.current === conversationId) {
          const latestRunSnapshot = await trpcClient.messageRouter.queryLatestConversationGeneration.query({ conversationId }).catch(() => null);
          if (!disposed && mountedRef.current && visibleConversationIdRef.current === conversationId) {
            setLatestRun(latestRunSnapshot ? { status: latestRunSnapshot.status, executorKind: latestRunSnapshot.executorKind } : null);
          }
          if (latestRunSnapshot?.status === 'error' && latestRunSnapshot.error) {
            const latestErrorCode = typeof latestRunSnapshot.errorCode === 'string' ? latestRunSnapshot.errorCode : undefined;
            if (
              maybeAutoResumeInterruptedRunRef.current?.({
                runId: typeof latestRunSnapshot.runId === 'string' ? latestRunSnapshot.runId : undefined,
                errorCode: latestErrorCode,
                canResend: latestRunSnapshot.canResend === true,
              })
            ) {
              return;
            }
            setError(
              new Error(
                formatStructuredInterruptionMessage(
                  latestErrorCode,
                  latestRunSnapshot.error,
                  typeof latestRunSnapshot.interruptedBackend === 'string' ? latestRunSnapshot.interruptedBackend : undefined,
                  typeof latestRunSnapshot.interruptionTimeoutMs === 'number' ? latestRunSnapshot.interruptionTimeoutMs : undefined,
                ),
              ),
            );
            setCanResend(latestRunSnapshot.canResend === true);
          }
        }
        return;
      }

      const owner = Symbol(conversationId);
      streamOwnerRef.current = owner;
      const streamState = createStreamUiState();
      const transcriptParts: Array<{ type: string } & Record<string, unknown>> = [];
      const agencySteps: ConversationAgencyStep[] = [];
      const fallbackEvents: ProviderFallbackEvent[] = [];
      const contextCheckpoints: ConversationContextCheckpoint[] = [];
      const eventIndexRef = { current: 0 };
      const terminalPollingRef = { current: false };
      setError(null);
      setCanResend(false);
      setPendingUserMessage(null);
      setStreaming(createEmptyStreamingState());
      void utils.conversationRouter.queryConversationById.invalidate({
        id: conversationId,
      });

      let settled = false;
      const settle = (status: 'completed' | 'failed' | 'cancelled' = 'completed', retain = true) => {
        if (settled) return;
        settled = true;
        if (streamOwnerRef.current !== owner) return;
        if (subscriptionRef.current?.runId === activeRun.runId) {
          subscriptionRef.current.unsubscribe();
          subscriptionRef.current = null;
        }
        markSubscriptionActive(false);
        setLatestRun({ status: status === 'failed' ? 'error' : status, executorKind: 'generative' });
        void refreshServerActiveRun();
        if (retain) retainCompletedResponse(activeRun.runId, streamState, transcriptParts, status);
        resetStreaming();
        if (streamOwnerRef.current === owner && mountedRef.current && visibleConversationIdRef.current === conversationId) {
          void utils.conversationRouter.queryConversationById.fetch({ id: conversationId }).catch(() => undefined);
        }
        acpUserPromptRef.current = null;
        setTimeout(() => {
          void Promise.all([
            utils.conversationRouter.queryConversationById.invalidate({
              id: conversationId,
            }),
            utils.conversationRouter.queryConversations.invalidate(),
          ]).finally(() => {
            const projectId = projectIdRef.current;
            if (projectId) {
              projectSyncOrchestrator.markDirtyAndSchedule(projectId);
            }
          });
        }, 150);
        // Poll for title updates (covers both new conversations and periodic regeneration)
        const pollDelays = [1500, 3000, 5500];
        for (const delay of pollDelays) {
          setTimeout(() => {
            void Promise.all([
              utils.conversationRouter.queryConversationById.invalidate({
                id: conversationId,
              }),
              utils.conversationRouter.queryConversations.invalidate(),
            ]);
          }, delay);
        }
      };

      const replaceSubscription = (sub: { unsubscribe: () => void }) => {
        subscriptionRef.current = {
          runId: activeRun.runId,
          conversationId,
          unsubscribe: () => sub.unsubscribe(),
          resolve: () => settle('cancelled', false),
          eventIndexRef,
        };
        markSubscriptionActive(true);
        setHasServerActiveRun(true);
      };
      const sub = subscribeConversationGeneration({
        runId: activeRun.runId,
        startedAt: activeRun.startedAt,
        conversationId,
        projectId: projectIdRef.current,
        streamState,
        transcriptParts,
        agencySteps,
        fallbackEvents,
        contextCheckpoints,
        eventIndexRef,
        terminalPollingRef,
        settle,
        isCurrentConversation: () => !settled && streamOwnerRef.current === owner && mountedRef.current && visibleConversationIdRef.current === conversationId,
        replaceSubscription,
        setError,
        setCanResend,
        maybeAutoResumeInterruptedRun: (autoResumeInput) => maybeAutoResumeInterruptedRunRef.current?.(autoResumeInput) ?? false,
        setStreaming: throttledSetStreaming,
        setAvailableAcpCommands,
        setAcpUserPrompt: replaceAcpUserPrompt,
        getAcpUserPrompt: () => acpUserPromptRef.current,
        utils,
      });
      // Some transports (notably the in-memory E2E transport) can settle
      // synchronously while subscribing. Do not retain a subscription that
      // has already completed, otherwise it prevents the next send.
      if (settled) {
        sub.unsubscribe();
      } else {
        replaceSubscription(sub);
      }
    };

    attachActiveRunRef.current = attachActiveRun;
    void attachActiveRun();

    return () => {
      disposed = true;
    };
  }, [conversationId, throttledSetStreaming, resetStreaming, utils, replaceAcpUserPrompt, markSubscriptionActive, refreshServerActiveRun, liveSurfaceActive]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      subscriptionRef.current?.unsubscribe();
      subscriptionRef.current?.resolve();
      subscriptionRef.current = null;
      markSubscriptionActive(false);
      streamingSchedulerRef.current?.cancel();
    };
  }, [markSubscriptionActive]);

  const cancel = useCallback(async () => {
    const pending = pendingStartRef.current;
    if (pending?.conversationId === conversationId) {
      pending.cancelled = true;
      if (pending.phase === 'request') {
        setStreaming((current) => (current ? { ...current, progress: { ...(current.progress ?? {}), phase: 'cancelling' } } : current));
        // A mutation in flight may already own a server run. Wait for its actual
        // ACK and cancel that exact ID; hiding it before then would be unsafe.
        return waitForPendingStartCancellation(pending.completion, () => {
          if (streamOwnerRef.current === pending.owner) setError(new Error(uiText('chat.progress.stopPending')));
        });
      }
      // The active-run guard has not dispatched anything. Its continuation is
      // fenced by cancelled, even if its response arrives after a new send.
      if (pendingStartRef.current === pending) pendingStartRef.current = null;
      pending.complete(true);
      if (streamOwnerRef.current === pending.owner) {
        streamOwnerRef.current = null;
        resetStreaming();
        setPendingUserMessage(null);
        markSubscriptionActive(false);
      }
      return true;
    }
    const current = subscriptionRef.current;
    try {
      const active = await trpcClient.messageRouter.queryActiveConversationGeneration.query({ conversationId }).catch(() => null);
      const target = resolveConversationGenerationCancelTarget({
        subscriptionRunId: current?.runId,
        activeRun: active ?? null,
        trustServerActiveState: true,
      });
      if (!target) {
        current?.unsubscribe();
        current?.resolve();
        subscriptionRef.current = null;
        resetStreaming();
        setPendingUserMessage(null);
        markSubscriptionActive(false);
        setHasServerActiveRun(false);
        acpUserPromptRef.current = null;
        return true;
      }
      const cancelledRun = await trpcClient.messageRouter.cancelConversationGeneration.mutate({ runId: target.runId, conversationId });
      setLatestRun({ status: cancelledRun?.status ?? 'cancelled', executorKind: cancelledRun?.executorKind });
      await Promise.all([
        utils.conversationRouter.queryConversationById.invalidate({ id: conversationId }),
        utils.conversationRouter.queryConversations.invalidate(),
      ]);
      await utils.conversationRouter.queryConversationById.fetch({ id: conversationId }).catch(() => undefined);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      if (isStaleConversationGenerationRunError(message)) {
        current?.unsubscribe();
        current?.resolve();
        subscriptionRef.current = null;
        resetStreaming();
        setPendingUserMessage(null);
        markSubscriptionActive(false);
        setHasServerActiveRun(false);
        acpUserPromptRef.current = null;
        void refreshServerActiveRun();
        return true;
      }
      setError(new Error(uiText('hooks.could.not.stop.generation.2f6366', { value0: message })));
      return false;
    }
    current?.unsubscribe();
    current?.resolve();
    subscriptionRef.current = null;
    resetStreaming();
    setPendingUserMessage(null);
    markSubscriptionActive(false);
    setHasServerActiveRun(false);
    acpUserPromptRef.current = null;
    void refreshServerActiveRun();
    void drainQueueRef.current?.();
    return true;
  }, [conversationId, resetStreaming, markSubscriptionActive, refreshServerActiveRun, utils]);

  const send = useCallback(
    async (
      userPrompt: string,
      attachments?: ConversationStreamAttachmentInput[],
      command?: ConversationCommandInvocation,
      options?: { editFromMessageId?: string },
    ) => {
      const requestProjectId = projectIdRef.current;
      const trimmed = userPrompt.trim();
      if (trimmed.length > 100_000 || logicalPayloadUpperBytes({ userPrompt: trimmed, attachments, command }, 512 * 1024 + 1) > 512 * 1024) {
        const cause = new Error(uiText('chat.history.queue.full'));
        setError(cause);
        throw cause;
      }
      if (!trimmed && !attachments?.length) {
        setError(new Error(uiText('hooks.empty.prompt.enter.a.message.before.sending.39aec4')));
        return;
      }
      if (subscriptionRef.current || pendingStartRef.current?.conversationId === conversationId) {
        await queueRef.current(trimmed, attachments, command);
        return;
      }

      // Render the user's bubble optimistically before any network round-trip so
      // the message leaves the composer and appears in the transcript instantly.
      // The duplicate-run guard below still runs; if this send has to be queued
      // instead, we clear the optimistic bubble before handing off to `queue`.
      const owner = Symbol(conversationId);
      streamOwnerRef.current = owner;
      let completeStart!: (success: boolean) => void;
      const pendingStart = {
        owner,
        conversationId,
        phase: 'guard' as 'guard' | 'request',
        cancelled: false,
        completion: new Promise<boolean>((resolve) => {
          completeStart = resolve;
        }),
        complete: (success: boolean) => completeStart(success),
      };
      pendingStartRef.current = pendingStart;
      const optimisticUserMessage = buildPendingUserMessage(trimmed, attachments);
      setError(null);
      setCanResend(false);
      setLatestRun(null);
      setPendingUserMessage(optimisticUserMessage);
      setStreaming(createEmptyStreamingState());

      const active = await trpcClient.messageRouter.queryActiveConversationGeneration.query({ conversationId }).catch(() => null);
      if (pendingStart.cancelled) return;
      if (streamOwnerRef.current !== owner) {
        if (pendingStartRef.current === pendingStart) pendingStartRef.current = null;
        pendingStart.complete(false);
        return;
      }
      if (active?.status === 'pending' || active?.status === 'running') {
        if (pendingStartRef.current === pendingStart) pendingStartRef.current = null;
        pendingStart.complete(true);
        setPendingUserMessage((current) => (current === optimisticUserMessage ? null : current));
        resetStreaming();
        await queueRef.current(trimmed, attachments, command);
        return;
      }

      lastSentRef.current = { userPrompt: trimmed, attachments, command };
      // A fresh user-initiated send restarts the auto-resume budget. An
      // auto-resume replays `send` while `autoResumeInFlightRef` is set, so we
      // must NOT reset the budget there — otherwise a restart loop would keep
      // re-sending forever.
      if (!autoResumeInFlightRef.current) {
        autoResumeAttemptsRef.current = 0;
        autoResumedRunIdsRef.current = new Set();
      }
      const streamState = createStreamUiState();
      const transcriptParts: Array<{ type: string } & Record<string, unknown>> = [];
      const agencySteps: ConversationAgencyStep[] = [];
      const fallbackEvents: ProviderFallbackEvent[] = [];
      const contextCheckpoints: ConversationContextCheckpoint[] = [];
      setStreaming(createEmptyStreamingState());

      return new Promise<void>((resolve) => {
        let settled = false;
        const settle = (status: 'completed' | 'failed' | 'cancelled' = 'completed', retain = true) => {
          if (settled) return;
          settled = true;
          if (streamOwnerRef.current !== owner) return;
          if (subscriptionRef.current?.conversationId === conversationId) {
            subscriptionRef.current.unsubscribe();
            subscriptionRef.current = null;
          }
          markSubscriptionActive(false);
          setLatestRun({ status: status === 'failed' ? 'error' : status, executorKind: 'generative' });
          void refreshServerActiveRun();
          void utils.goalRouter.queryGoal.invalidate({ conversationId });
          if (retain) retainCompletedResponse(streamStateRunId, streamState, transcriptParts, status);
          resetStreaming();
          if (mountedRef.current && visibleConversationIdRef.current === conversationId) {
            void utils.conversationRouter.queryConversationById.fetch({ id: conversationId }).catch(() => undefined);
          } else {
            void utils.conversationRouter.queryConversationById.fetch({ id: conversationId }).catch(() => undefined);
          }
          setTimeout(() => {
            void Promise.all([
              utils.conversationRouter.queryConversationById.invalidate({
                id: conversationId,
              }),
              utils.conversationRouter.queryConversations.invalidate(),
            ]).finally(() => {
              const projectId = projectIdRef.current;
              if (projectId) {
                projectSyncOrchestrator.markDirtyAndSchedule(projectId);
              }
            });
          }, 150);
          // Poll for title updates (covers both new conversations and periodic regeneration)
          const pollDelays = [1500, 3000, 5500];
          for (const delay of pollDelays) {
            setTimeout(() => {
              void Promise.all([
                utils.conversationRouter.queryConversationById.invalidate({
                  id: conversationId,
                }),
                utils.conversationRouter.queryConversations.invalidate(),
              ]);
            }, delay);
          }
        };
        let streamStateRunId: string | undefined;

        pendingStart.phase = 'request';
        trpcClient.messageRouter.startConversationGeneration
          .mutate({
            conversationId,
            ...(requestProjectId ? { projectId: requestProjectId } : {}),
            userPrompt: trimmed,
            attachments,
            ...(resolvedAgentId ? { agentId: resolvedAgentId } : {}),
            ...(context ? { context } : {}),
            ...(warmSessionIdRef.current ? { warmSessionId: warmSessionIdRef.current } : {}),
            ...(command?.commandId ? { commandId: command.commandId } : {}),
            ...(command?.commandOrigin ? { commandOrigin: command.commandOrigin, commandName: command.commandName } : {}),
            ...(options?.editFromMessageId ? { editFromMessageId: options.editFromMessageId } : {}),
          })
          .then(async (run) => {
            streamStateRunId = run.runId;
            void utils.goalRouter.queryGoal.invalidate({ conversationId });
            if (pendingStart.cancelled) {
              try {
                // Never pass conversationId here: a stale ID must not fall back
                // to a newer run in the same conversation.
                await trpcClient.messageRouter.cancelConversationGeneration.mutate({ runId: run.runId });
                if (pendingStartRef.current === pendingStart) pendingStartRef.current = null;
                pendingStart.complete(true);
                if (streamOwnerRef.current === owner) {
                  setPendingUserMessage(null);
                  setError(null);
                }
                settle('cancelled', false);
                resolve();
                return;
              } catch (cause) {
                pendingStart.complete(false);
                if (streamOwnerRef.current === owner)
                  setError(new Error(uiText('hooks.could.not.stop.generation.2f6366', { value0: extractStreamErrorMessage(cause) })));
                // Cancellation failed: attach the acknowledged run below so it
                // remains visible and the normal Stop action can retry.
              }
            }
            if (pendingStartRef.current === pendingStart) pendingStartRef.current = null;
            pendingStart.complete(!pendingStart.cancelled);
            if (settled) return;
            if (streamOwnerRef.current !== owner || !mountedRef.current || visibleConversationIdRef.current !== conversationId) {
              resolve();
              return;
            }
            if (!surfaceActiveRef.current) {
              setHasServerActiveRun(true);
              resetStreaming();
              resolve();
              return;
            }
            setStreaming((current) =>
              current ? { ...current, runId: run.runId, progress: { phase: 'preparing', runId: run.runId, startedAt: run.startedAt } } : current,
            );
            const eventIndexRef = { current: 0 };
            const terminalPollingRef = { current: false };
            const replaceSubscription = (sub: { unsubscribe: () => void }) => {
              subscriptionRef.current = {
                runId: run.runId,
                conversationId,
                unsubscribe: () => sub.unsubscribe(),
                resolve: () => settle('cancelled', false),
                eventIndexRef,
              };
              markSubscriptionActive(true);
              setHasServerActiveRun(true);
            };
            const sub = subscribeConversationGeneration({
              runId: run.runId,
              startedAt: run.startedAt,
              conversationId,
              projectId: projectIdRef.current,
              streamState,
              transcriptParts,
              agencySteps,
              fallbackEvents,
              contextCheckpoints,
              eventIndexRef,
              terminalPollingRef,
              settle,
              isCurrentConversation: () =>
                !settled && streamOwnerRef.current === owner && mountedRef.current && visibleConversationIdRef.current === conversationId,
              replaceSubscription,
              setError,
              setCanResend,
              maybeAutoResumeInterruptedRun: (autoResumeInput) => maybeAutoResumeInterruptedRunRef.current?.(autoResumeInput) ?? false,
              setStreaming: throttledSetStreaming,
              setAvailableAcpCommands,
              setAcpUserPrompt: replaceAcpUserPrompt,
              getAcpUserPrompt: () => acpUserPromptRef.current,
              utils,
            });
            // A synchronous terminal event can run `settle` before subscribe
            // returns. Retaining that completed subscription would block all
            // subsequent messages in this conversation.
            if (settled) {
              sub.unsubscribe();
            } else {
              replaceSubscription(sub);
            }
            resolve();
          })
          .catch((err: unknown) => {
            if (pendingStartRef.current === pendingStart) pendingStartRef.current = null;
            pendingStart.complete(false);
            if (streamOwnerRef.current !== owner) {
              resolve();
              return;
            }
            const message = err instanceof Error ? err.message : String(err);
            // A duplicate send for a conversation that already has a healthy
            // active run is benign — do NOT show an interruption banner. Attach
            // to the in-flight run instead so its stream/result surfaces normally.
            if (/already has an active generation/i.test(message)) {
              settle();
              void refreshServerActiveRun().then(() => attachActiveRunRef.current?.());
              resolve();
              return;
            }
            setError(new Error(formatStreamRecoveryMessage(goalErrorMessage(extractStreamErrorMessage(err)))));
            settle('failed', false);
            resolve();
          });
      });
    },
    [
      context,
      conversationId,
      resolvedAgentId,
      utils,
      throttledSetStreaming,
      resetStreaming,
      retainCompletedResponse,
      markSubscriptionActive,
      refreshServerActiveRun,
      replaceAcpUserPrompt,
    ],
  );
  const sendWithGoalCommand = useCallback(
    async (
      userPrompt: string,
      attachments?: ConversationStreamAttachmentInput[],
      command?: ConversationCommandInvocation,
      options?: { editFromMessageId?: string },
    ) => {
      const handled = await handleGoalSlashCommand(userPrompt, conversationId, () => utils.goalRouter.queryGoal.invalidate({ conversationId }), setError);
      if (handled) return;
      await send(userPrompt, attachments, command, options);
    },
    [conversationId, send, utils],
  );
  const continueGeneration = useCallback(async () => {
    const requestProjectId = projectIdRef.current;
    if (subscriptionRef.current || pendingStartRef.current?.conversationId === conversationId) return;

    const owner = Symbol(conversationId);
    streamOwnerRef.current = owner;
    let completeStart!: (success: boolean) => void;
    const pendingStart = {
      owner,
      conversationId,
      phase: 'guard' as 'guard' | 'request',
      cancelled: false,
      completion: new Promise<boolean>((resolve) => {
        completeStart = resolve;
      }),
      complete: (success: boolean) => completeStart(success),
    };
    pendingStartRef.current = pendingStart;
    setError(null);
    setCanResend(false);
    setLatestRun(null);
    setStreaming(createEmptyStreamingState());

    const active = await trpcClient.messageRouter.queryActiveConversationGeneration.query({ conversationId }).catch(() => null);
    if (pendingStart.cancelled) return;
    if (streamOwnerRef.current !== owner) {
      if (pendingStartRef.current === pendingStart) pendingStartRef.current = null;
      pendingStart.complete(false);
      return;
    }
    if (active?.status === 'pending' || active?.status === 'running') {
      if (pendingStartRef.current === pendingStart) pendingStartRef.current = null;
      pendingStart.complete(true);
      resetStreaming();
      void refreshServerActiveRun().then(() => attachActiveRunRef.current?.());
      return;
    }

    autoResumeAttemptsRef.current = 0;
    autoResumedRunIdsRef.current = new Set();
    const streamState = createStreamUiState();
    const transcriptParts: Array<{ type: string } & Record<string, unknown>> = [];
    const agencySteps: ConversationAgencyStep[] = [];
    const fallbackEvents: ProviderFallbackEvent[] = [];
    const contextCheckpoints: ConversationContextCheckpoint[] = [];
    setStreaming(createEmptyStreamingState());

    return new Promise<void>((resolve) => {
      let settled = false;
      let streamStateRunId: string | undefined;
      const settle = (status: 'completed' | 'failed' | 'cancelled' = 'completed', retain = true) => {
        if (settled) return;
        settled = true;
        if (streamOwnerRef.current !== owner) return;
        if (subscriptionRef.current?.conversationId === conversationId) {
          subscriptionRef.current.unsubscribe();
          subscriptionRef.current = null;
        }
        markSubscriptionActive(false);
        setLatestRun({ status: status === 'failed' ? 'error' : status, executorKind: 'generative' });
        void refreshServerActiveRun();
        void utils.goalRouter.queryGoal.invalidate({ conversationId });
        if (retain) retainCompletedResponse(streamStateRunId, streamState, transcriptParts, status);
        resetStreaming();
        void utils.conversationRouter.queryConversationById.fetch({ id: conversationId }).catch(() => undefined);
        setTimeout(() => {
          void Promise.all([
            utils.conversationRouter.queryConversationById.invalidate({ id: conversationId }),
            utils.conversationRouter.queryConversations.invalidate(),
          ]).finally(() => {
            const projectId = projectIdRef.current;
            if (projectId) projectSyncOrchestrator.markDirtyAndSchedule(projectId);
          });
        }, 150);
      };

      pendingStart.phase = 'request';
      trpcClient.messageRouter.continueConversationGeneration
        .mutate({
          conversationId,
          ...(requestProjectId ? { projectId: requestProjectId } : {}),
          ...(resolvedAgentId ? { agentId: resolvedAgentId } : {}),
          ...(context ? { context } : {}),
          ...(warmSessionIdRef.current ? { warmSessionId: warmSessionIdRef.current } : {}),
        })
        .then(async (run) => {
          streamStateRunId = run.runId;
          void utils.goalRouter.queryGoal.invalidate({ conversationId });
          if (pendingStart.cancelled) {
            try {
              await trpcClient.messageRouter.cancelConversationGeneration.mutate({ runId: run.runId });
              if (pendingStartRef.current === pendingStart) pendingStartRef.current = null;
              pendingStart.complete(true);
              if (streamOwnerRef.current === owner) setError(null);
              settle('cancelled', false);
              resolve();
              return;
            } catch (cause) {
              pendingStart.complete(false);
              if (streamOwnerRef.current === owner)
                setError(new Error(uiText('hooks.could.not.stop.generation.2f6366', { value0: extractStreamErrorMessage(cause) })));
            }
          }
          if (pendingStartRef.current === pendingStart) pendingStartRef.current = null;
          pendingStart.complete(!pendingStart.cancelled);
          if (settled) return;
          if (streamOwnerRef.current !== owner || !mountedRef.current || visibleConversationIdRef.current !== conversationId) {
            resolve();
            return;
          }
          if (!surfaceActiveRef.current) {
            setHasServerActiveRun(true);
            resetStreaming();
            resolve();
            return;
          }
          setStreaming((current) =>
            current ? { ...current, runId: run.runId, progress: { phase: 'preparing', runId: run.runId, startedAt: run.startedAt } } : current,
          );
          // Refresh transcript immediately so any superseded empty attempt disappears cleanly.
          void utils.conversationRouter.queryConversationById.invalidate({ id: conversationId });
          const eventIndexRef = { current: 0 };
          const terminalPollingRef = { current: false };
          const replaceSubscription = (sub: { unsubscribe: () => void }) => {
            subscriptionRef.current = {
              runId: run.runId,
              conversationId,
              unsubscribe: () => sub.unsubscribe(),
              resolve: () => settle('cancelled', false),
              eventIndexRef,
            };
            markSubscriptionActive(true);
            setHasServerActiveRun(true);
          };
          const sub = subscribeConversationGeneration({
            runId: run.runId,
            startedAt: run.startedAt,
            conversationId,
            projectId: projectIdRef.current,
            streamState,
            transcriptParts,
            agencySteps,
            fallbackEvents,
            contextCheckpoints,
            eventIndexRef,
            terminalPollingRef,
            settle,
            isCurrentConversation: () =>
              !settled && streamOwnerRef.current === owner && mountedRef.current && visibleConversationIdRef.current === conversationId,
            replaceSubscription,
            setError,
            setCanResend,
            maybeAutoResumeInterruptedRun: (autoResumeInput) => maybeAutoResumeInterruptedRunRef.current?.(autoResumeInput) ?? false,
            setStreaming: throttledSetStreaming,
            setAvailableAcpCommands,
            setAcpUserPrompt: replaceAcpUserPrompt,
            getAcpUserPrompt: () => acpUserPromptRef.current,
            utils,
          });
          if (settled) {
            sub.unsubscribe();
          } else {
            replaceSubscription(sub);
          }
          resolve();
        })
        .catch((err: unknown) => {
          if (pendingStartRef.current === pendingStart) pendingStartRef.current = null;
          pendingStart.complete(false);
          if (streamOwnerRef.current !== owner) {
            resolve();
            return;
          }
          const message = err instanceof Error ? err.message : String(err);
          if (/already has an active generation/i.test(message)) {
            settle('completed', false);
            void refreshServerActiveRun().then(() => attachActiveRunRef.current?.());
            resolve();
            return;
          }
          setError(new Error(formatStreamRecoveryMessage(goalErrorMessage(extractStreamErrorMessage(err)))));
          settle('failed', false);
          resolve();
        });
    });
  }, [
    context,
    conversationId,
    resolvedAgentId,
    utils,
    throttledSetStreaming,
    resetStreaming,
    retainCompletedResponse,
    markSubscriptionActive,
    refreshServerActiveRun,
    replaceAcpUserPrompt,
  ]);
  sendRef.current = sendWithGoalCommand;
  const queueRef = useRef<(userPrompt: string, attachments?: ConversationStreamAttachmentInput[], command?: ConversationCommandInvocation) => Promise<void>>(
    async () => {},
  );
  const drainQueueRef = useRef<(() => Promise<void>) | null>(null);
  const resend = useCallback(async () => {
    let last = lastSentRef.current;
    if (!last) {
      const page = await trpcClient.messageRouter.queryConversationMessagesPage.query({ conversationId, limit: 10 }).catch(() => null);
      const user = [...(page?.messages ?? [])].reverse().find((message) => message.role === MessageRole.USER);
      if (user) last = await recoverDurableConversationRequest(conversationId, user as unknown as ConversationMessage);
    }
    if (!last) {
      setError(new Error(uiText('chat.history.request.unavailable')));
      return;
    }
    await sendWithGoalCommand(last.userPrompt, last.attachments, last.command);
  }, [sendWithGoalCommand, conversationId]);

  // Automatically resumes an interrupted generation without user action when the
  // interruption is a transient environment failure (e.g. the local service was
  // restarted). Replays the last sent prompt through the same path as the manual
  // "Resend" control, guarded by a per-run attempt budget and a short backoff so
  // a crash loop cannot re-send forever. Falls back to surfacing the manual
  // "Resend" affordance once the budget is exhausted.
  const maybeAutoResumeInterruptedRun = useCallback(
    (input: { runId?: string; errorCode?: string; canResend?: boolean }): boolean => {
      if (!isAutoResumableInterruptionCode(input.errorCode)) return false;
      if (input.canResend !== true) return false;
      if (!lastSentRef.current) return false;
      if (autoResumeInFlightRef.current) return true;
      // Never auto-resume the same interrupted run twice; the multiple detection
      // paths (subscribe/settle/attach + the active-run poller) can each observe
      // the same terminal run.
      const runId = input.runId;
      if (runId) {
        if (autoResumedRunIdsRef.current.has(runId)) return false;
        autoResumedRunIdsRef.current.add(runId);
      }
      if (autoResumeAttemptsRef.current >= MAX_AUTO_RESUME_ATTEMPTS) return false;

      autoResumeAttemptsRef.current += 1;
      autoResumeInFlightRef.current = true;
      // Clear the interruption banner so the user sees generation resume rather
      // than a lingering error + "Resend" button.
      setCanResend(false);
      setError(null);
      setTimeout(() => {
        void (async () => {
          try {
            // A concurrent generation may have been (re)started meanwhile; the
            // `send` path already guards against duplicate active runs.
            if (!mountedRef.current || visibleConversationIdRef.current !== conversationId) return;
            await resend();
          } finally {
            autoResumeInFlightRef.current = false;
          }
        })();
      }, AUTO_RESUME_BACKOFF_MS);
      return true;
    },
    [conversationId, resend],
  );
  const maybeAutoResumeInterruptedRunRef = useRef(maybeAutoResumeInterruptedRun);
  useEffect(() => {
    maybeAutoResumeInterruptedRunRef.current = maybeAutoResumeInterruptedRun;
  }, [maybeAutoResumeInterruptedRun]);

  const drainQueue = useCallback(async () => {
    if (drainingQueueRef.current) return;
    drainingQueueRef.current = true;
    try {
      while (queuedMessagesRef.current.length > 0) {
        if (!mountedRef.current || visibleConversationIdRef.current !== conversationId) return;
        if (pendingStartRef.current?.conversationId === conversationId) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          continue;
        }
        const active = await trpcClient.messageRouter.queryActiveConversationGeneration.query({ conversationId }).catch(() => null);
        if (!mountedRef.current || visibleConversationIdRef.current !== conversationId) return;
        if (
          pendingStartRef.current?.conversationId === conversationId ||
          subscriptionRef.current ||
          active?.status === 'pending' ||
          active?.status === 'running' ||
          acpUserPromptRef.current?.status === 'pending'
        ) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          continue;
        }
        const [next, ...remaining] = queuedMessagesRef.current;
        replaceQueuedMessages(remaining);
        if (!next) continue;
        await sendRef.current(
          next.userPrompt,
          next.attachments,
          next.commandOrigin && next.commandName ? { commandId: next.commandId, commandOrigin: next.commandOrigin, commandName: next.commandName } : undefined,
        );
      }
    } finally {
      drainingQueueRef.current = false;
    }
  }, [conversationId, replaceQueuedMessages]);

  const queue = useCallback(
    async (userPrompt: string, attachments?: ConversationStreamAttachmentInput[], command?: ConversationCommandInvocation) => {
      const handled = await handleGoalSlashCommand(userPrompt, conversationId, () => utils.goalRouter.queryGoal.invalidate({ conversationId }), setError);
      if (handled) return;
      const pending = { userPrompt, attachments, command };
      if (
        userPrompt.length > 100_000 ||
        queuedMessagesRef.current.length >= 32 ||
        logicalPayloadUpperBytes([...queuedMessagesRef.current, pending], 1024 * 1024 + 1) > 1024 * 1024
      ) {
        const cause = new Error(uiText('chat.history.queue.full'));
        setError(cause);
        return Promise.reject(cause);
      }
      replaceQueuedMessages([
        ...queuedMessagesRef.current,
        {
          id: crypto.randomUUID(),
          userPrompt,
          attachments,
          commandId: command?.commandId,
          commandOrigin: command?.commandOrigin,
          commandName: command?.commandName,
        },
      ]);
      void drainQueue();
      return Promise.resolve();
    },
    [conversationId, drainQueue, replaceQueuedMessages, utils],
  );
  queueRef.current = queue;
  drainQueueRef.current = drainQueue;

  const steer = useCallback(
    async (queuedMessageId: string) => {
      if (acpUserPromptRef.current?.status === 'pending') return;
      const selected = queuedMessagesRef.current.find((message) => message.id === queuedMessageId);
      if (!selected) return;
      if (!(await cancel())) return;
      replaceQueuedMessages(prioritizeQueuedConversationMessage(queuedMessagesRef.current, queuedMessageId));
      void drainQueue();
    },
    [cancel, drainQueue, replaceQueuedMessages],
  );

  const updateQueuedMessage = useCallback(
    (queuedMessageId: string, userPrompt: string) => {
      const next = updateQueuedConversationMessage(queuedMessagesRef.current, queuedMessageId, userPrompt);
      if (userPrompt.length > 100_000 || logicalPayloadUpperBytes(next, 1024 * 1024 + 1) > 1024 * 1024) {
        setError(new Error(uiText('chat.history.queue.full')));
        return;
      }
      replaceQueuedMessages(next);
    },
    [replaceQueuedMessages],
  );

  const removeQueuedMessage = useCallback(
    (queuedMessageId: string) => {
      replaceQueuedMessages(removeQueuedConversationMessage(queuedMessagesRef.current, queuedMessageId));
    },
    [replaceQueuedMessages],
  );

  const respondToAcpUserPrompt = useCallback(
    async (input: { outcome: AcpUserPromptOutcome; answers?: AcpUserPromptAnswer[] }) => {
      const prompt = acpUserPromptRef.current;
      const runId =
        subscriptionRef.current?.runId ?? (await trpcClient.messageRouter.queryActiveConversationGeneration.query({ conversationId }).catch(() => null))?.runId;
      if (!prompt || !runId || prompt.status !== 'pending') return;
      replaceAcpUserPrompt({ ...prompt, status: 'submitting' });
      try {
        await trpcClient.messageRouter.respondAcpUserPrompt.mutate({
          runId,
          requestId: prompt.requestId,
          outcome: input.outcome,
          answers: input.answers,
        });
      } catch (err) {
        replaceAcpUserPrompt({ ...prompt, status: 'pending' });
        setError(new Error(formatStreamRecoveryMessage(goalErrorMessage(extractStreamErrorMessage(err)))));
      }
    },
    [conversationId, replaceAcpUserPrompt],
  );

  const conversationMessages = ((conversation.data as { messages?: ConversationMessage[] } | undefined)?.messages ?? []) as ConversationMessage[];
  const mergedMessages = mergePendingUserMessage(mergeCompletedResponses(conversationMessages, completedResponses), pendingUserMessage);
  const isLoading = (conversation.isLoading || history.isLoading) && conversationMessages.length === 0;
  const canContinue = isConversationGenerationResumable({
    isGenerating,
    isLoading,
    queuedCount,
    latestRun,
    messages: mergedMessages,
  });
  return {
    messages: mergedMessages,
    historyNavigation: history.navigation,
    contextCheckpoints: conversation.data?.contextCheckpoints ?? [],
    streaming,
    isGenerating,
    error:
      error ??
      (surfaceActive && (!liveAdmitted || history.waitingForBudget) ? new Error(uiText('chat.history.budget.waiting')) : null) ??
      (conversation.error ? new Error(conversation.error.message) : null),
    canContinue,
    continueGeneration,
    resend: canResend ? resend : null,
    isLoading,
    send: sendWithGoalCommand,
    queue,
    steer,
    queuedMessages,
    updateQueuedMessage,
    removeQueuedMessage,
    queuedCount,
    availableAcpCommands,
    respondToAcpUserPrompt,
    cancel,
  };
}

const conversationReplayModes = new WeakSet<ReturnType<typeof createStreamUiState>>();
const streamSourceReconcilers = new WeakMap<ReturnType<typeof createStreamUiState>, StreamSourceReconciler>();
function subscribeConversationGeneration(input: {
  startedAt?: string;
  progress?: ConversationProgress;
  runId: string;
  conversationId: string;
  projectId?: string | null;
  streamState: ReturnType<typeof createStreamUiState>;
  transcriptParts: Array<{ type: string } & Record<string, unknown>>;
  agencySteps: ConversationAgencyStep[];
  fallbackEvents: ProviderFallbackEvent[];
  contextCheckpoints: ConversationContextCheckpoint[];
  eventIndexRef: { current: number };
  terminalPollingRef: { current: boolean };
  settle: (status?: 'completed' | 'failed' | 'cancelled') => void;
  isCurrentConversation: () => boolean;
  replaceSubscription: (subscription: { unsubscribe: () => void }) => void;
  setError: (error: Error | null) => void;
  setCanResend?: (canResend: boolean) => void;
  maybeAutoResumeInterruptedRun?: (input: { runId?: string; errorCode?: string; canResend?: boolean }) => boolean;
  setStreaming: (state: ConversationStreamingState | null | (() => ConversationStreamingState | null)) => void;
  setAvailableAcpCommands: (commands: Array<{ name: string; description: string; inputHint?: string | null }>) => void;
  setAcpUserPrompt: (prompt: AcpUserPromptState | null) => void;
  getAcpUserPrompt: () => AcpUserPromptState | null;
  utils: ReturnType<typeof trpc.useUtils>;
  fromEventIndex?: number;
}) {
  let sourceReconciler = streamSourceReconcilers.get(input.streamState);
  if (!sourceReconciler) {
    sourceReconciler = new StreamSourceReconciler();
    streamSourceReconcilers.set(input.streamState, sourceReconciler);
  }
  const publish = (event: Record<string, unknown>) => {
    input.progress = advanceConversationProgress(input.progress ?? { phase: 'preparing', startedAt: input.startedAt }, event, input.streamState.toolCalls);
    input.setStreaming(() => ({
      runId: input.runId,
      recoveringFromJournal: conversationReplayModes.has(input.streamState),
      progress: {
        ...(input.progress ?? { phase: 'preparing', startedAt: input.startedAt }),
        runId: input.runId,
        conversationId: input.conversationId,
        projectId: input.projectId ?? null,
      },
      text: input.streamState.text,
      toolCalls: input.streamState.toolCalls.map(toAgentToolCall),
      parts: input.streamState.parts.map(toAgentPart),
      agencySteps: [...input.agencySteps],
      fallbackEvents: [...input.fallbackEvents],
      contextCheckpoints: [...input.contextCheckpoints],
      usage: input.streamState.usage,
      acpUserPrompt: input.getAcpUserPrompt(),
      subagents: [...input.streamState.subagents.values()],
    }));
  };
  publish({});
  let structuredInterruptionSeen = false;
  let transportClosed = false,
    stopped = false;
  let transport: { unsubscribe: () => void } | undefined;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let replay: ReturnType<typeof startConversationJournalReplay> | undefined;
  let lastLiveControlIndex = -1,
    lastControlSnapshotNextIndex = -1,
    lastClosedSnapshotKey = '';
  const refreshClosedInput = (value: unknown) => {
    const record = value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
    const key = record ? String(record.requestId ?? '') + ':' + String(record.version ?? '') : '';
    if (key === lastClosedSnapshotKey) return;
    lastClosedSnapshotKey = key;
    void input.utils.messageRouter.queryLatestConversationGeneration.invalidate?.({ conversationId: input.conversationId });
  };
  const current = () => !stopped && input.isCurrentConversation();
  const pendingSnapshot = (prompts: unknown[], snapshotEventIndex?: number) => {
    if (
      (snapshotEventIndex === undefined && lastLiveControlIndex >= 0) ||
      (snapshotEventIndex !== undefined && (snapshotEventIndex <= lastLiveControlIndex || snapshotEventIndex < lastControlSnapshotNextIndex))
    )
      return;
    if (snapshotEventIndex !== undefined) lastControlSnapshotNextIndex = Math.max(lastControlSnapshotNextIndex, snapshotEventIndex);
    const value = prompts.find((value) => value && typeof value === 'object' && typeof (value as Record<string, unknown>).requestId === 'string') as
      | Record<string, unknown>
      | undefined;
    if (value) {
      if (input.getAcpUserPrompt()?.requestId !== value.requestId) applyEvent({ ...value, type: 'acp-user-prompt' }, true);
    } else if (input.getAcpUserPrompt()) {
      input.setAcpUserPrompt(null);
      publish({});
    }
  };
  const resumeControls = (index: number) => {
    if (!current() || !transportClosed) return;
    input.eventIndexRef.current = Math.max(input.eventIndexRef.current, index);
    transportClosed = false;
    transport = attach(input.eventIndexRef.current);
  };
  const beginReplay = (control: Record<string, unknown>) => {
    conversationReplayModes.add(input.streamState);
    pendingSnapshot(
      Array.isArray(control.pendingPrompts) ? control.pendingPrompts : [],
      typeof control.nextEventIndex === 'number' ? control.nextEventIndex : undefined,
    );
    refreshClosedInput(control.closedInputRequest);
    if (!replay) {
      resetStreamUiState(input.streamState);
      resetStreamPresentationBudget(input.streamState);
      sourceReconciler = new StreamSourceReconciler();
      streamSourceReconcilers.set(input.streamState, sourceReconciler);
      input.transcriptParts.length = 0;
      input.agencySteps.length = 0;
      input.fallbackEvents.length = 0;
      input.contextCheckpoints.length = 0;
      publish({});
      replay = startConversationJournalReplay({
        isCurrent: current,
        fetchPage: async (cursor, signal) =>
          (await trpcClient.messageRouter.queryConversationGenerationReplayPage.query(
            {
              conversationId: input.conversationId,
              runId: input.runId,
              ...(cursor ? { executionId: cursor.executionId, afterSequence: cursor.sequence, afterPartIndex: cursor.partIndex } : {}),
            },
            { signal },
          )) as ConversationReplayPage,
        apply: (payload) => {
          if (['acp-user-prompt', 'acp-user-prompt-resolved', 'finish', 'generation-interrupted'].includes(String(payload.type))) {
            sourceReconciler!.prepare(payload).commit();
            return;
          }
          applyEvent(payload, true);
        },
        pending: (prompts, page) => pendingSnapshot(prompts, page.snapshotEventIndex),
        onPage: (page) => {
          resumeControls(page.liveFromEventIndex);
          refreshClosedInput(page.closedInputRequest);
        },
        error: (error) => {
          if (current()) input.setError(new Error(formatStreamRecoveryMessage(extractStreamErrorMessage(error))));
        },
        terminal: async (status, signal) => {
          if (!current()) return;
          // Canonical history is authoritative even when finish raced a ring gap.
          const canonical = await trpcClient.messageRouter.queryConversationMessagesPage.query(
            { conversationId: input.conversationId, limit: 100 },
            { signal },
          );
          if (status === 'completed' && !canonical.messages.some((message) => message.role === 'assistant' && message.generationRunId === input.runId)) {
            // Closed runs persist a checkpoint, rather than an assistant message.
            // The bounded run snapshot is canonical; original checkpoint bodies stay explicit-only.
            const run = await trpcClient.messageRouter.queryConversationGenerationRun.query({ runId: input.runId }, { signal });
            if (run?.executorKind !== 'closed' || run.runId !== input.runId || run.conversationId !== input.conversationId || run.status !== 'completed')
              throw new Error('CONVERSATION_REPLAY_CANONICAL_MESSAGE_MISSING');
          }
          if (!current()) return;
          await input.utils.messageRouter.queryConversationMessagesPage.invalidate?.({ conversationId: input.conversationId });
          if (status === 'completed') input.setError(null);
          conversationReplayModes.delete(input.streamState);
          input.terminalPollingRef.current = false;
          await settleAfterProviderFinish(input, status, signal);
        },
      });
    }
  };
  const applyEvent = (part: unknown, durable = false) => {
    if (!current()) return;
    let commitSource = () => {};
    const apply = () => {
      if (!part || typeof part !== 'object') return;
      const raw = part as Record<string, unknown>;
      if (!durable && ['acp-user-prompt', 'acp-user-prompt-resolved', 'closed-input-request'].includes(String(raw.type))) {
        if (conversationReplayModes.has(input.streamState) && (typeof raw.eventIndex !== 'number' || raw.eventIndex < lastControlSnapshotNextIndex)) return;
        if (typeof raw.eventIndex === 'number') lastLiveControlIndex = Math.max(lastLiveControlIndex, raw.eventIndex);
      }
      if (!durable && raw.type === 'stream-resync-required') {
        beginReplay(raw);
        return;
      }
      if (
        !durable &&
        conversationReplayModes.has(input.streamState) &&
        ![
          'acp-user-prompt',
          'acp-user-prompt-resolved',
          'generation-progress',
          'acp-commands',
          'generation-interrupted',
          'error',
          'closed-input-request',
        ].includes(String(raw.type))
      )
        return;
      if (raw.type === 'closed-input-request') {
        refreshClosedInput(raw);
        return;
      }
      if (raw.type === 'acp-commands') {
        const commands = Array.isArray(raw.commands)
          ? raw.commands.filter((command): command is { name: string; description: string; inputHint?: string | null } =>
              Boolean(command && typeof command === 'object' && typeof (command as { name?: unknown }).name === 'string'),
            )
          : [];
        input.setAvailableAcpCommands(commands);
        publish(raw);
        return;
      }
      if (raw.type === 'conversation-created') {
        publish(raw);
        return;
      }

      const decision = sourceReconciler!.prepare(!durable && conversationReplayModes.has(input.streamState) ? { ...raw, journalSource: undefined } : raw);
      if (decision.duplicate) return;
      commitSource = decision.commit;
      if (decision.gap) deferStreamUiPresentation(input.streamState, uiText('chat.history.preview.deferred'));
      const p = decision.event as { type?: string } & Record<string, unknown>;
      const presentationAdmitted = admitStreamPresentationEvent(input.streamState, p, uiText('chat.history.preview.deferred'));
      if (presentationAdmitted && typeof p.type === 'string') input.transcriptParts.push({ ...p, type: p.type });
      if (!presentationAdmitted) {
        input.transcriptParts.length = 0;
        input.agencySteps.length = 0;
        input.fallbackEvents.length = 0;
        input.contextCheckpoints.length = 0;
        // Requests, permission resolution, errors and terminal remain actionable.
        const controls = new Set(['acp-user-prompt', 'acp-user-prompt-resolved', 'error', 'finish', 'generation-interrupted', 'generation-progress']);
        if (!controls.has(p.type ?? '')) {
          publish({ type: p.type });
          return;
        }
      }
      if (p.type === 'acp-user-prompt') {
        const runId = input.runId;
        if (!runId || typeof p.requestId !== 'string' || !Array.isArray(p.questions)) return;
        const nextPrompt: AcpUserPromptState = {
          requestId: p.requestId,
          runId,
          toolCallId: typeof p.toolCallId === 'string' ? p.toolCallId : undefined,
          title: typeof p.title === 'string' ? p.title : undefined,
          method: p.method === 'elicitation/create' ? 'elicitation/create' : 'cursor/ask_question',
          questions: p.questions as AcpUserPromptState['questions'],
          status: 'pending',
        };
        input.setAcpUserPrompt(nextPrompt);
        publish(p);
        return;
      }
      if (p.type === 'acp-user-prompt-resolved') {
        input.setAcpUserPrompt(null);
        publish(p);
        return;
      }
      if (p.type === 'generation-progress') {
        // The backend reports preparation/dispatch/persistence boundaries.
      } else if (p.type === 'step-start') {
        const parsed = parseStreamUiEvent(p);
        if (parsed && parsed.type !== 'error') reduceParsedStreamUiEvent(input.streamState, parsed);
        upsertAgencyStep(input.agencySteps, p, 'run');
      } else if (p.type === 'step-done') {
        upsertAgencyStep(input.agencySteps, p, 'done');
      } else if (p.type === 'quality-gate-result') {
        upsertAgencyStep(input.agencySteps, p, p.passed === false ? 'error' : 'done');
      } else if (
        p.type === 'text-delta' ||
        p.type === 'reasoning-start' ||
        p.type === 'reasoning-delta' ||
        p.type === 'reasoning' ||
        p.type === 'reasoning-end' ||
        p.type === 'tool-call' ||
        p.type === 'tool-result' ||
        p.type === 'tool-error' ||
        p.type === 'tool-output-available' ||
        p.type === 'tool-output-error' ||
        p.type === 'tool-output-denied' ||
        p.type === 'cognitive-operation' ||
        p.type === 'action-surface' ||
        p.type === 'context-compaction-started' ||
        p.type === 'context-compaction-completed' ||
        p.type === 'context-compaction-failed' ||
        p.type === 'finish-step' ||
        p.type === 'finish'
      ) {
        const parsed = parseStreamUiEvent(p);
        if (parsed && parsed.type !== 'error') reduceParsedStreamUiEvent(input.streamState, parsed);
      } else if (p.type === 'generation-interrupted') {
        structuredInterruptionSeen = true;
        const interruptionCode = typeof p.code === 'string' ? p.code : undefined;
        if (
          input.maybeAutoResumeInterruptedRun?.({
            runId: input.runId,
            errorCode: interruptionCode,
            canResend: p.canResend === true,
          })
        ) {
          // Auto-resume scheduled; skip surfacing the interruption banner.
          return;
        }
        input.setCanResend?.(p.canResend === true);
        input.setError(
          new Error(
            formatStructuredInterruptionMessage(
              interruptionCode,
              typeof p.message === 'string' ? p.message : undefined,
              typeof p.interruptedBackend === 'string' ? p.interruptedBackend : undefined,
              typeof p.timeoutMs === 'number' ? p.timeoutMs : undefined,
            ),
          ),
        );
      } else if (p.type === 'error') {
        const parsed = parseStreamUiEvent(p);
        if (!structuredInterruptionSeen) {
          input.setError(new Error(formatStreamRecoveryMessage(parsed?.type === 'error' ? parsed.message : uiText('hooks.generation.error.6eef24'))));
        }
        if (!conversationReplayModes.has(input.streamState)) input.settle('failed');
        return;
      } else if (p.type === 'provider-fallback') {
        const from = typeof p.from === 'string' ? p.from : '';
        const to = typeof p.to === 'string' ? p.to : '';
        const providerType = p.providerType === 'acp' ? 'acp' : 'model';
        const reason = typeof p.reason === 'string' ? p.reason : undefined;
        const hadToolActivity = p.hadToolActivity === true ? true : undefined;
        input.fallbackEvents.push({ from, to, providerType, reason, hadToolActivity });
      } else if (p.type === 'context-compacted') {
        const checkpoint = p.checkpoint as ConversationContextCheckpoint | undefined;
        if (checkpoint?.id && !input.contextCheckpoints.some((existing) => existing.id === checkpoint.id)) {
          input.contextCheckpoints.push(checkpoint);
          void input.utils.conversationRouter.queryConversationById.invalidate({ id: input.conversationId });
        }
      } else if (typeof p.type === 'string' && (p.type.startsWith('subagent-') || p.type.startsWith('advisor-'))) {
        const parsed = parseStreamUiEvent(p);
        if (parsed && parsed.type !== 'error') reduceParsedStreamUiEvent(input.streamState, parsed);
      } else {
        return;
      }
      publish(p);
      // `finish` closes the provider protocol, but the server still needs to
      // persist the assistant message. Keep the live bubble visible until
      // the generation subscription completes; settling here creates a gap
      // where the partial UI disappears before the durable reply exists.
      // Some subscription transports do not reliably deliver `onComplete`
      // after a view is detached and reattached. Once the provider reports
      // its final `finish`, also watch the durable run status and settle as
      // soon as persistence has completed.
      if (p.type === 'finish') {
        if (!conversationReplayModes.has(input.streamState)) void settleAfterProviderFinish(input);
      }
    };
    apply();
    commitSource();
    if (!durable && (part as Record<string, unknown>)?.type !== 'acp-commands') {
      const index = (part as Record<string, unknown>)?.eventIndex;
      input.eventIndexRef.current = typeof index === 'number' ? Math.max(input.eventIndexRef.current, index + 1) : input.eventIndexRef.current + 1;
    }
  };
  const attach = (fromEventIndex: number) =>
    trpcClient.messageRouter.subscribeConversationGeneration.subscribe(
      { runId: input.runId, fromEventIndex },
      {
        onData: (part) => {
          if (transportClosed || !current()) return;
          const event = part as unknown as Record<string, unknown>;
          if (
            event.type !== 'stream-resync-required' &&
            event.type !== 'acp-commands' &&
            typeof event.eventIndex === 'number' &&
            event.eventIndex < input.eventIndexRef.current
          )
            return;
          applyEvent(part);
        },
        onError: (err: unknown) => {
          if (transportClosed || !input.isCurrentConversation()) return;
          transportClosed = true;
          transport?.unsubscribe();
          if (conversationReplayModes.has(input.streamState)) {
            if (reconnectTimer) clearTimeout(reconnectTimer);
            reconnectTimer = setTimeout(() => resumeControls(input.eventIndexRef.current), 500);
            return;
          }
          void recoverSubscriptionOrSettle(input, err);
        },
        onComplete: () => {
          if (transportClosed || !input.isCurrentConversation()) return;
          transportClosed = true;
          if (conversationReplayModes.has(input.streamState)) return;
          void recoverSubscriptionOrSettle(input);
        },
      },
    );
  transport = attach(input.fromEventIndex ?? input.eventIndexRef.current);
  return {
    unsubscribe() {
      stopped = true;
      transportClosed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      replay?.stop();
      conversationReplayModes.delete(input.streamState);
      transport?.unsubscribe();
    },
  };
}

const TERMINAL_RUN_POLL_DELAYS_MS = [0, 50, 100, 200, 400, 800, 1600] as const;

async function settleAfterProviderFinish(
  input: Parameters<typeof subscribeConversationGeneration>[0],
  fallbackStatus?: string,
  signal?: AbortSignal,
): Promise<void> {
  if (conversationReplayModes.has(input.streamState)) return;
  if (input.terminalPollingRef.current) return;
  input.terminalPollingRef.current = true;

  try {
    for (const delayMs of TERMINAL_RUN_POLL_DELAYS_MS) {
      if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
      if (!input.isCurrentConversation()) return;

      const runSnapshot = await trpcClient.messageRouter.queryConversationGenerationRun.query({ runId: input.runId }, { signal }).catch(() => null);
      if (!input.isCurrentConversation()) return;
      if (conversationReplayModes.has(input.streamState)) return;
      if (!runSnapshot || runSnapshot.status === 'pending' || runSnapshot.status === 'running') continue;

      if (runSnapshot.status === 'error' && runSnapshot.error) {
        if (
          input.maybeAutoResumeInterruptedRun?.({
            runId: input.runId,
            errorCode: runSnapshot.errorCode,
            canResend: runSnapshot.canResend === true,
          })
        ) {
          input.settle('failed');
          return;
        }
        input.setCanResend?.(runSnapshot.canResend === true);
        input.setError(
          new Error(
            formatStructuredInterruptionMessage(
              runSnapshot.errorCode,
              runSnapshot.error,
              runSnapshot.interruptedBackend,
              typeof runSnapshot.interruptionTimeoutMs === 'number' ? runSnapshot.interruptionTimeoutMs : undefined,
            ),
          ),
        );
      }
      input.settle(runSnapshot.status === 'cancelled' ? 'cancelled' : runSnapshot.status === 'error' ? 'failed' : 'completed');
      return;
    }
    input.settle(fallbackStatus === 'error' ? 'failed' : fallbackStatus === 'cancelled' ? 'cancelled' : 'completed');
  } finally {
    input.terminalPollingRef.current = false;
  }
}

async function recoverSubscriptionOrSettle(input: Parameters<typeof subscribeConversationGeneration>[0], transportError?: unknown): Promise<void> {
  if (!input.isCurrentConversation()) return;
  const activeRun = await trpcClient.messageRouter.queryActiveConversationGeneration.query({ conversationId: input.conversationId }).catch(() => null);
  if (!input.isCurrentConversation()) return;
  if (activeRun?.runId === input.runId && (activeRun.status === 'pending' || activeRun.status === 'running')) {
    const nextSubscription = subscribeConversationGeneration({
      ...input,
      fromEventIndex: input.eventIndexRef.current,
    });
    input.replaceSubscription(nextSubscription);
    return;
  }

  const runSnapshot = await trpcClient.messageRouter.queryConversationGenerationRun.query({ runId: input.runId }).catch(() => null);
  if (!input.isCurrentConversation()) return;
  if (runSnapshot?.status === 'error' && runSnapshot.error) {
    if (
      input.maybeAutoResumeInterruptedRun?.({
        runId: input.runId,
        errorCode: runSnapshot.errorCode,
        canResend: runSnapshot.canResend === true,
      })
    ) {
      input.settle('failed');
      return;
    }
    input.setCanResend?.(runSnapshot.canResend === true);
    input.setError(
      new Error(
        formatStructuredInterruptionMessage(
          runSnapshot.errorCode,
          runSnapshot.error,
          runSnapshot.interruptedBackend,
          typeof runSnapshot.interruptionTimeoutMs === 'number' ? runSnapshot.interruptionTimeoutMs : undefined,
        ),
      ),
    );
    input.settle('failed');
    return;
  }

  if (transportError) {
    input.setError(new Error(formatStreamRecoveryMessage(extractStreamErrorMessage(transportError))));
  }
  input.settle(runSnapshot?.status === 'cancelled' ? 'cancelled' : runSnapshot?.status === 'error' || transportError ? 'failed' : 'completed');
}

function createEmptyStreamingState(current?: ConversationStreamingState | null): ConversationStreamingState {
  return {
    runId: current?.runId,
    progress: current?.progress ?? { phase: 'submitting' },
    text: current?.text ?? '',
    toolCalls: current?.toolCalls ?? [],
    parts: current?.parts ?? [],
    agencySteps: current?.agencySteps ?? [],
    fallbackEvents: current?.fallbackEvents ?? [],
    contextCheckpoints: current?.contextCheckpoints ?? [],
    usage: current?.usage,
    acpUserPrompt: current?.acpUserPrompt ?? null,
    subagents: current?.subagents ?? [],
  };
}

function buildPendingUserMessage(userPrompt: string, attachments?: ConversationStreamAttachmentInput[]): ConversationMessage {
  const fileAttachments = attachments?.map((attachment) => ({
    id: attachment.id ?? crypto.randomUUID(),
    name: attachment.name ?? attachment.path?.split('/').pop() ?? uiText('components.file.aaf389'),
    mimeType: attachment.mimeType ?? 'application/octet-stream',
    size: attachment.size ?? 0,
  }));
  return {
    id: `pending-${Date.now()}` as ConversationMessage['id'],
    role: MessageRole.USER,
    content: [{ type: 'text', text: userPrompt }],
    attachments: fileAttachments,
    createdAt: new Date(),
  };
}

function mergePendingUserMessage(messages: ConversationMessage[], pending: ConversationMessage | null): ConversationMessage[] {
  if (!pending) return messages;
  const pendingText = messageText(pending);
  const alreadyPersisted = messages.some((message) => message.role === MessageRole.USER && messageText(message) === pendingText);
  return alreadyPersisted ? messages : [...messages, pending].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
}

function mergeCompletedResponses(messages: ConversationMessage[], completed: ConversationMessage[]): ConversationMessage[] {
  const terminalByRun = new Map(completed.map((response) => [response.generationRunId, response]));
  const visible = messages.map((message) => {
    const retained = message.role === MessageRole.ASSISTANT ? terminalByRun.get(message.generationRunId) : undefined;
    return retained && (message.lifecycleStatus === 'accepted' || message.lifecycleStatus === 'generating') ? { ...retained, id: message.id } : message;
  });
  const missing = completed.filter(
    (response) => !visible.some((message) => message.role === MessageRole.ASSISTANT && message.generationRunId === response.generationRunId),
  );
  return missing.length ? [...visible, ...missing].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) : visible;
}

function messageText(message: ConversationMessage): string {
  if (typeof message.content === 'string') return message.content;
  return message.content
    .map((part) => {
      if (part.type === 'text') return part.text;
      const metadata = part as { name?: string; url?: string };
      return metadata.name ?? metadata.url ?? '';
    })
    .join(' ')
    .trim();
}

async function recoverDurableConversationRequest(conversationId: string, message: ConversationMessage) {
  if (!(message as unknown as { presentation?: { detailAvailable?: boolean } }).presentation?.detailAvailable) return recoverConversationRequest(message);
  try {
    const metadata = message as unknown as { presentation: { originalBytes: number } };
    if (metadata.presentation.originalBytes <= 262144) {
      const original = await trpcClient.messageRouter.queryConversationMessageDetail.query({ conversationId, messageId: message.id });
      return recoverConversationRequest(original as unknown as ConversationMessage);
    }
    const segments: string[] = [];
    let characters = 0,
      offset = 0;
    for (;;) {
      const page = await trpcClient.messageRouter.queryConversationMessageContentRange.query({
        conversationId,
        messageId: message.id,
        field: 'content',
        offset,
        limitBytes: 16384,
      });
      characters += page.text.length;
      if (characters > 512 * 1024) return null;
      segments.push(page.text);
      if (page.nextOffset === null) break;
      offset = page.nextOffset;
    }
    const content: unknown = JSON.parse(segments.join(''));
    return recoverConversationRequest({ ...message, content } as ConversationMessage);
  } catch {
    return null;
  }
}

function recoverConversationRequest(message: ConversationMessage): {
  userPrompt: string;
  attachments?: ConversationStreamAttachmentInput[];
} | null {
  if (typeof message.content === 'string') return message.content.trim() ? { userPrompt: message.content.trim() } : null;
  const userPrompt = message.content
    .filter((part) => part.type === 'text')
    .map((part) => (part.type === 'text' ? part.text : ''))
    .join('\n')
    .trim();
  const attachments = message.content.flatMap((part) => {
    if ((part.type !== 'file' && part.type !== 'image') || !part.path) return [];
    return [
      {
        kind: 'file' as const,
        id: part.attachmentId,
        path: part.path,
        name: part.name,
        mimeType: part.mimeType ?? part.mediaType,
        size: part.size,
      },
    ];
  });
  if (!userPrompt && attachments.length === 0) return null;
  return { userPrompt, ...(attachments.length ? { attachments } : {}) };
}

const toolOutputPresentationCache = new WeakMap<
  StreamUiToolCall,
  { out: string | undefined; errorMessage: string | undefined; inferredStatus: ReturnType<typeof inferToolOutputStatus> }
>();
function toAgentToolCall(toolCall: StreamUiToolCall): AgentMsgToolCall {
  let output = toolOutputPresentationCache.get(toolCall);
  if (!output || output.out !== toolCall.out) {
    output = { out: toolCall.out, errorMessage: extractStructuredToolErrorMessage(toolCall.out), inferredStatus: inferToolOutputStatus(toolCall.out) };
    toolOutputPresentationCache.set(toolCall, output);
  }
  return {
    id: toolCall.id,
    name: toolCall.name,
    startedAt: toolCall.startedAt,
    completedAt: toolCall.completedAt,
    input: toolCall.input,
    out: toolCall.out,
    acpKind: toolCall.acpKind,
    status: toolCall.status ?? output.inferredStatus ?? 'running',
    errorMessage: output.errorMessage,
    agentName: toolCall.agentName,
    stepName: toolCall.stepName,
    ...(toolCall.children?.length ? { children: toolCall.children.map((child) => ({ ...child })) } : {}),
    ...(toolCall.logs?.length ? { logs: [...toolCall.logs] } : {}),
  };
}

function toAgentPart(part: StreamUiPart): AgentMsgPart {
  if (part.type === 'tool-call') {
    return {
      type: 'tool-call',
      toolCall: toAgentToolCall(part.toolCall),
      agentName: part.agentName,
      stepName: part.stepName,
    };
  }
  return part;
}

function upsertAgencyStep(agencySteps: ConversationAgencyStep[], part: Record<string, unknown>, status: ConversationAgencyStep['status']): void {
  const id = typeof part.stepId === 'string' ? part.stepId : typeof part.stepName === 'string' ? part.stepName : 'step';
  const name = typeof part.stepName === 'string' ? part.stepName : id;
  const existing = agencySteps.find((step) => step.id === id);
  const next: ConversationAgencyStep = {
    id,
    name,
    status,
    attempt: typeof part.attempt === 'number' ? part.attempt : existing?.attempt,
    maxRetries: typeof part.maxRetries === 'number' ? part.maxRetries : existing?.maxRetries,
    passed: typeof part.passed === 'boolean' ? part.passed : existing?.passed,
    feedback: typeof part.feedback === 'string' ? part.feedback : existing?.feedback,
  };

  for (const step of agencySteps) {
    if (status === 'run' && step.status === 'run' && step.id !== id) {
      step.status = 'done';
    }
  }

  if (existing) {
    Object.assign(existing, next);
    return;
  }
  agencySteps.push(next);
}
