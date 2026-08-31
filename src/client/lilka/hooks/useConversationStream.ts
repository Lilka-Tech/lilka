import { useCallback, useEffect, useRef, useState } from 'react';
import { projectSyncOrchestrator } from '@/client/lilka/features/projects/sync/ProjectSyncOrchestrator';
import { trpc, trpcClient } from '@/client/lilka/service';
import { extractStructuredToolErrorMessage, inferToolOutputStatus } from '@/client/lilka/utils/infer-tool-output-status';
import {
  createStreamUiState,
  parseStreamUiEvent,
  reduceParsedStreamUiEvent,
  type StreamUiPart,
  type StreamUiToolCall,
} from '@/client/lilka/utils/stream-event-state';
import type { ConversationMessageInput } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import type { ConversationStreamAttachmentInput, WorkspaceContextInput } from '@/server/lilka/messages/inbound/dtos/message.dto';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import type { ConversationContextCheckpoint } from '@/server/shared/types/message-generation.type';
import type { AgentMsgPart, AgentMsgProps, AgentMsgToolCall } from '../components/molecules/AgentMsg/AgentMsg';

export type ConversationMessage = ConversationMessageInput;

export interface ProviderFallbackEvent {
  from: string;
  to: string;
  providerType: 'model' | 'acp';
}

export interface ConversationStreamingState {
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

export interface UseConversationStreamOptions {
  /** Conversation aggregate id (from `conversationRouter`). */
  conversationId: string;
  /**
   * Optional agent override for agent-kind conversations. The conversation row
   * remains the history container; this controls which assistant answers now.
   */
  agentId?: string;
  /** Reuse a server-side warm ACP session for faster time-to-first-token. */
  warmSessionId?: string | null;
  /** Legacy prop kept optional for older call sites; conversation streams do not use it. */
  taskId?: string;
  /** Workspace context sent to the model and used as default cwd for workspace tools. */
  context?: WorkspaceContextInput;
}

export interface UseConversationStreamReturn {
  /** Persisted messages from the conversation aggregate. */
  messages: ConversationMessage[];
  /** In-flight assistant response. `null` when no stream is active. */
  streaming: ConversationStreamingState | null;
  /** Latest stream error (if any). Cleared on the next `send()`. */
  error: Error | null;
  /** Whether the conversation query is loading. */
  isLoading: boolean;
  /** Send a user prompt with optional persisted attachments (uploaded beforehand). */
  send: (userPrompt: string, attachments?: ConversationStreamAttachmentInput[]) => Promise<void>;
  /** Cancel the in-flight stream (no-op if nothing is streaming). */
  cancel: () => void;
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
export function useConversationStream({ conversationId, agentId, warmSessionId, context }: UseConversationStreamOptions): UseConversationStreamReturn {
  const utils = trpc.useUtils();
  const conversation = trpc.conversationRouter.queryConversationById.useQuery({ id: conversationId });

  const [streaming, setStreaming] = useState<ConversationStreamingState | null>(null);
  const [pendingUserMessage, setPendingUserMessage] = useState<ConversationMessage | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const subscriptionRef = useRef<{
    runId: string;
    conversationId: string;
    unsubscribe: () => void;
    resolve: () => void;
    eventIndexRef: { current: number };
  } | null>(null);
  const visibleConversationIdRef = useRef(conversationId);
  const projectIdRef = useRef<string | null>(null);
  const streamingRef = useRef<ConversationStreamingState | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const throttledSetStreaming = useCallback((state: ConversationStreamingState | null) => {
    streamingRef.current = state;
    if (!rafIdRef.current) {
      rafIdRef.current = requestAnimationFrame(() => {
        setStreaming(streamingRef.current ? { ...streamingRef.current } : null);
        rafIdRef.current = null;
      });
    }
  }, []);
  // Clears streaming state immediately and in sync with the throttled ref/rAF above,
  // so a pending animation frame can't resurrect a stale (e.g. errored-out) tool-call
  // display after settle()/reset already cleared it.
  const resetStreaming = useCallback(() => {
    streamingRef.current = null;
    if (rafIdRef.current) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    setStreaming(null);
  }, []);
  const conversationAgentId =
    conversation.data?.kind === ConversationKind.AGENT && typeof conversation.data.targetId === 'string' ? conversation.data.targetId : undefined;
  const resolvedAgentId = agentId ?? conversationAgentId;
  const warmSessionIdRef = useRef(warmSessionId ?? null);
  useEffect(() => {
    warmSessionIdRef.current = warmSessionId ?? null;
  }, [warmSessionId]);

  useEffect(() => {
    projectIdRef.current = typeof conversation.data?.projectId === 'string' ? conversation.data.projectId : null;
  }, [conversation.data?.projectId]);

  useEffect(() => {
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
  }, [conversationId, resetStreaming]);

  useEffect(() => {
    let disposed = false;

    const attachActiveRun = async () => {
      if (subscriptionRef.current) return;
      const activeRun = await trpcClient.messageRouter.queryActiveConversationGeneration.query({ conversationId }).catch(() => null);
      if (
        disposed ||
        subscriptionRef.current ||
        visibleConversationIdRef.current !== conversationId ||
        activeRun?.conversationId !== conversationId ||
        (activeRun.status !== 'pending' && activeRun.status !== 'running')
      ) {
        return;
      }

      const streamState = createStreamUiState();
      const agencySteps: ConversationAgencyStep[] = [];
      const fallbackEvents: ProviderFallbackEvent[] = [];
      const contextCheckpoints: ConversationContextCheckpoint[] = [];
      const eventIndexRef = { current: 0 };
      setError(null);
      setPendingUserMessage(null);
      setStreaming({ text: '', toolCalls: [], parts: [], agencySteps: [], fallbackEvents: [], contextCheckpoints: [] });
      void utils.conversationRouter.queryConversationById.invalidate({ id: conversationId });

      let settled = false;
      const settle = () => {
        if (settled) return;
        settled = true;
        if (subscriptionRef.current?.conversationId === conversationId) {
          subscriptionRef.current = null;
        }
        if (!disposed && visibleConversationIdRef.current === conversationId) {
          resetStreaming();
        }
        setTimeout(() => {
          void Promise.all([
            utils.conversationRouter.queryConversationById.invalidate({ id: conversationId }),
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
              utils.conversationRouter.queryConversationById.invalidate({ id: conversationId }),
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
          resolve: settle,
          eventIndexRef,
        };
      };
      const sub = subscribeConversationGeneration({
        runId: activeRun.runId,
        conversationId,
        streamState,
        agencySteps,
        fallbackEvents,
        contextCheckpoints,
        eventIndexRef,
        settle,
        isCurrentConversation: () => visibleConversationIdRef.current === conversationId,
        replaceSubscription,
        setError,
        setStreaming: throttledSetStreaming,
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

    void attachActiveRun();

    return () => {
      disposed = true;
    };
  }, [conversationId, throttledSetStreaming, resetStreaming, utils]);

  useEffect(() => {
    return () => {
      subscriptionRef.current?.unsubscribe();
      subscriptionRef.current?.resolve();
      subscriptionRef.current = null;
      if (rafIdRef.current) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, []);

  const cancel = useCallback(() => {
    const current = subscriptionRef.current;
    if (current) {
      void trpcClient.messageRouter.cancelConversationGeneration.mutate({ runId: current.runId }).catch(() => {});
    }
    current?.unsubscribe();
    current?.resolve();
    subscriptionRef.current = null;
    resetStreaming();
    setPendingUserMessage(null);
  }, [resetStreaming]);

  const send = useCallback(
    (userPrompt: string, attachments?: ConversationStreamAttachmentInput[]) => {
      const trimmed = userPrompt.trim();
      if (!trimmed && !attachments?.length) {
        setError(new Error('Prompt vazio: digite uma mensagem antes de enviar.'));
        return Promise.resolve();
      }
      if (subscriptionRef.current) {
        setError(new Error('Aguarde a resposta em andamento terminar ou cancele antes de enviar outra mensagem.'));
        return Promise.resolve();
      }

      setError(null);
      setPendingUserMessage(buildPendingUserMessage(trimmed, attachments));
      const streamState = createStreamUiState();
      const agencySteps: ConversationAgencyStep[] = [];
      const fallbackEvents: ProviderFallbackEvent[] = [];
      const contextCheckpoints: ConversationContextCheckpoint[] = [];
      setStreaming({ text: '', toolCalls: [], parts: [], agencySteps: [], fallbackEvents: [], contextCheckpoints: [] });

      return new Promise<void>((resolve) => {
        let settled = false;
        const settle = () => {
          if (settled) return;
          settled = true;
          const isVisibleConversation = visibleConversationIdRef.current === conversationId;
          if (subscriptionRef.current?.conversationId === conversationId) {
            subscriptionRef.current = null;
          }
          if (isVisibleConversation) {
            setPendingUserMessage(null);
            resetStreaming();
          }
          setTimeout(() => {
            void Promise.all([
              utils.conversationRouter.queryConversationById.invalidate({ id: conversationId }),
              utils.conversationRouter.queryConversations.invalidate(),
            ]).finally(() => {
              const projectId = projectIdRef.current;
              if (projectId) {
                projectSyncOrchestrator.markDirtyAndSchedule(projectId);
              }
              resolve();
            });
          }, 150);
          // Poll for title updates (covers both new conversations and periodic regeneration)
          const pollDelays = [1500, 3000, 5500];
          for (const delay of pollDelays) {
            setTimeout(() => {
              void Promise.all([
                utils.conversationRouter.queryConversationById.invalidate({ id: conversationId }),
                utils.conversationRouter.queryConversations.invalidate(),
              ]);
            }, delay);
          }
        };

        trpcClient.messageRouter.startConversationGeneration
          .mutate({
            conversationId,
            userPrompt: trimmed,
            attachments,
            ...(resolvedAgentId ? { agentId: resolvedAgentId } : {}),
            ...(context ? { context } : {}),
            ...(warmSessionIdRef.current ? { warmSessionId: warmSessionIdRef.current } : {}),
          })
          .then((run) => {
            if (settled) return;
            const eventIndexRef = { current: 0 };
            const replaceSubscription = (sub: { unsubscribe: () => void }) => {
              subscriptionRef.current = { runId: run.runId, conversationId, unsubscribe: () => sub.unsubscribe(), resolve: settle, eventIndexRef };
            };
            const sub = subscribeConversationGeneration({
              runId: run.runId,
              conversationId,
              streamState,
              agencySteps,
              fallbackEvents,
              contextCheckpoints,
              eventIndexRef,
              settle,
              isCurrentConversation: () => visibleConversationIdRef.current === conversationId,
              replaceSubscription,
              setError,
              setStreaming: throttledSetStreaming,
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
          })
          .catch((err: unknown) => {
            setError(new Error(formatStreamRecoveryMessage(extractStreamErrorMessage(err))));
            settle();
          });
      });
    },
    [context, conversationId, resolvedAgentId, utils, throttledSetStreaming, resetStreaming],
  );

  return {
    messages: mergePendingUserMessage((conversation.data?.messages ?? []) as unknown as ConversationMessage[], pendingUserMessage),
    streaming,
    error,
    isLoading: conversation.isLoading,
    send,
    cancel,
  };
}

function subscribeConversationGeneration(input: {
  runId: string;
  conversationId: string;
  streamState: ReturnType<typeof createStreamUiState>;
  agencySteps: ConversationAgencyStep[];
  fallbackEvents: ProviderFallbackEvent[];
  contextCheckpoints: ConversationContextCheckpoint[];
  eventIndexRef: { current: number };
  settle: () => void;
  isCurrentConversation: () => boolean;
  replaceSubscription: (subscription: { unsubscribe: () => void }) => void;
  setError: (error: Error | null) => void;
  setStreaming: (state: ConversationStreamingState | null) => void;
  utils: ReturnType<typeof trpc.useUtils>;
  fromEventIndex?: number;
}) {
  return trpcClient.messageRouter.subscribeConversationGeneration.subscribe(
    { runId: input.runId, fromEventIndex: input.fromEventIndex ?? input.eventIndexRef.current },
    {
      onData: (part) => {
        input.eventIndexRef.current += 1;
        if (!input.isCurrentConversation()) return;
        if (!part || typeof part !== 'object') return;
        const p = part as { type?: string } & Record<string, unknown>;
        if (p.type === 'conversation-created') {
          return;
        }
        if (p.type === 'step-start') {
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
          p.type === 'finish-step' ||
          p.type === 'finish'
        ) {
          const parsed = parseStreamUiEvent(p);
          if (parsed && parsed.type !== 'error') reduceParsedStreamUiEvent(input.streamState, parsed);
        } else if (p.type === 'error') {
          const parsed = parseStreamUiEvent(p);
          input.setError(new Error(formatStreamRecoveryMessage(parsed?.type === 'error' ? parsed.message : 'Erro na geração')));
          input.settle();
          return;
        } else if (p.type === 'provider-fallback') {
          const from = typeof p.from === 'string' ? p.from : '';
          const to = typeof p.to === 'string' ? p.to : '';
          const providerType = p.providerType === 'acp' ? 'acp' : 'model';
          input.fallbackEvents.push({ from, to, providerType });
        } else if (p.type === 'context-compacted') {
          const checkpoint = p.checkpoint as ConversationContextCheckpoint | undefined;
          if (checkpoint?.id && !input.contextCheckpoints.some((existing) => existing.id === checkpoint.id)) {
            input.contextCheckpoints.push(checkpoint);
            void input.utils.conversationRouter.queryConversationById.invalidate({ id: input.conversationId });
          }
        } else {
          return;
        }
        input.setStreaming({
          text: input.streamState.text,
          toolCalls: input.streamState.toolCalls.map(toAgentToolCall),
          parts: input.streamState.parts.map(toAgentPart),
          agencySteps: [...input.agencySteps],
          fallbackEvents: [...input.fallbackEvents],
          contextCheckpoints: [...input.contextCheckpoints],
          usage: input.streamState.usage,
        });
        // `finish` is the protocol-level terminal event. Waiting only for the
        // transport to close can leave the subscription registered after the
        // composer is enabled, blocking the next message.
        if (p.type === 'finish') {
          void input.utils.conversationRouter.queryConversations.invalidate();
          void input.utils.conversationRouter.queryConversationById.invalidate({ id: input.conversationId });
          input.settle();
        }
      },
      onError: (err: unknown) => {
        if (!input.isCurrentConversation()) return;
        void recoverSubscriptionOrSettle(input, err);
      },
      onComplete: () => {
        if (!input.isCurrentConversation()) return;
        void recoverSubscriptionOrSettle(input);
      },
    },
  );
}

async function recoverSubscriptionOrSettle(input: Parameters<typeof subscribeConversationGeneration>[0], transportError?: unknown): Promise<void> {
  const activeRun = await trpcClient.messageRouter.queryActiveConversationGeneration.query({ conversationId: input.conversationId }).catch(() => null);
  if (input.isCurrentConversation() && activeRun?.runId === input.runId && (activeRun.status === 'pending' || activeRun.status === 'running')) {
    const nextSubscription = subscribeConversationGeneration({
      ...input,
      fromEventIndex: input.eventIndexRef.current,
    });
    input.replaceSubscription(nextSubscription);
    return;
  }

  const runSnapshot = await trpcClient.messageRouter.queryConversationGenerationRun.query({ runId: input.runId }).catch(() => null);
  if (runSnapshot?.status === 'error' && runSnapshot.error) {
    input.setError(new Error(formatStreamRecoveryMessage(runSnapshot.error)));
    input.settle();
    return;
  }

  if (transportError) {
    input.setError(new Error(formatStreamRecoveryMessage(extractStreamErrorMessage(transportError))));
  }
  input.settle();
}

function buildPendingUserMessage(userPrompt: string, attachments?: ConversationStreamAttachmentInput[]): ConversationMessage {
  const fileAttachments = attachments?.map((attachment) => ({
    id: attachment.id ?? crypto.randomUUID(),
    name: attachment.name ?? attachment.path?.split('/').pop() ?? 'Arquivo',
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
  return alreadyPersisted ? messages : [...messages, pending];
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

function toAgentToolCall(toolCall: StreamUiToolCall): AgentMsgToolCall {
  return {
    id: toolCall.id,
    name: toolCall.name,
    input: toolCall.input,
    out: toolCall.out,
    status: toolCall.out ? inferToolOutputStatus(toolCall.out) : 'running',
    errorMessage: extractStructuredToolErrorMessage(toolCall.out),
    agentName: toolCall.agentName,
    stepName: toolCall.stepName,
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

function extractStreamErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  if (err && typeof err === 'object') {
    const e = err as {
      data?: { error?: { message?: string } };
      message?: string;
      shape?: { message?: string };
    };
    return e.shape?.message || e.data?.error?.message || e.message || 'Erro na geração';
  }
  return 'Erro na geração';
}

function formatStreamRecoveryMessage(rawMessage: string): string {
  const message = rawMessage.trim() || 'Erro na geração';
  if (message.includes('Reenvie a mensagem')) return message;
  const lower = message.toLowerCase();
  const likelyWhy =
    lower.includes('timeout') || lower.includes('timed out')
      ? 'Provável causa: timeout, provider lento ou ferramenta local sem resposta.'
      : lower.includes('unauthorized') || lower.includes('forbidden') || lower.includes('permission') || lower.includes('denied')
        ? 'Provável causa: credencial, permissão de ferramenta ou provider não configurado.'
        : lower.includes('model') || lower.includes('provider') || lower.includes('api key')
          ? 'Provável causa: modelo ou provider incompleto na configuração do agente.'
          : 'Provável causa: falha no stream, provider indisponível ou erro em uma ferramenta chamada pelo agente.';
  return `A geração foi interrompida: ${message}. ${likelyWhy} Próximo passo: abra Logs para ver o evento completo, ajuste a configuração do agente ou da ferramenta e reenvie a mensagem.`;
}
