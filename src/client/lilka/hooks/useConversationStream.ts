import { useCallback, useEffect, useRef, useState } from 'react';
import { trpc, trpcClient } from '@/client/lilka/service';
import {
  createStreamUiState,
  parseStreamUiEvent,
  reduceParsedStreamUiEvent,
  type StreamUiPart,
  type StreamUiToolCall,
} from '@/client/lilka/utils/stream-event-state';
import type { ConversationMessageInput } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
import type { WorkspaceContextInput } from '@/server/lilka/messages/inbound/dtos/message.dto';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import type { AgentMsgPart, AgentMsgToolCall } from '../components/molecules/AgentMsg';

export type ConversationMessage = ConversationMessageInput;

export interface ConversationStreamingState {
  /** Accumulated assistant text (token-by-token). */
  text: string;
  /** Tool calls emitted so far, normalized to chat-display shape. */
  toolCalls: AgentMsgToolCall[];
  /** Ordered render parts, preserving text/tool/reasoning sequence. */
  parts: AgentMsgPart[];
  /** Runtime agency step progress emitted by the task executor. */
  agencySteps: ConversationAgencyStep[];
}

export interface ConversationAgencyStep {
  id: string;
  name: string;
  status: 'queued' | 'run' | 'done' | 'error';
  attempt?: number;
  maxRetries?: number;
  passed?: boolean;
  feedback?: string;
  returnToStepId?: string;
}

export interface UseConversationStreamOptions {
  /** Conversation aggregate id (from `conversationRouter`). */
  conversationId: string;
  /**
   * Optional agent override for agent-kind conversations. The conversation row
   * remains the history container; this controls which assistant answers now.
   */
  agentId?: string;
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
  send: (userPrompt: string, attachments?: Array<{ id: string; name: string; mimeType: string; size: number }>) => Promise<void>;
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
export function useConversationStream({ conversationId, agentId, context }: UseConversationStreamOptions): UseConversationStreamReturn {
  const utils = trpc.useUtils();
  const conversation = trpc.conversationRouter.queryConversationById.useQuery({ id: conversationId });

  const [streaming, setStreaming] = useState<ConversationStreamingState | null>(null);
  const [pendingUserMessage, setPendingUserMessage] = useState<ConversationMessage | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const subscriptionRef = useRef<{ id: number; unsubscribe: () => void; resolve: () => void } | null>(null);
  const streamIdRef = useRef(0);

  useEffect(() => {
    return () => {
      subscriptionRef.current?.unsubscribe();
      subscriptionRef.current?.resolve();
      subscriptionRef.current = null;
    };
  }, []);

  const cancel = useCallback(() => {
    const current = subscriptionRef.current;
    current?.unsubscribe();
    current?.resolve();
    subscriptionRef.current = null;
    setStreaming(null);
    setPendingUserMessage(null);
  }, []);

  const send = useCallback(
    (userPrompt: string, attachments?: Array<{ id: string; name: string; mimeType: string; size: number }>) => {
      cancel();
      const streamId = streamIdRef.current + 1;
      streamIdRef.current = streamId;
      const trimmed = userPrompt.trim();
      if (!trimmed) {
        setError(new Error('Prompt vazio: digite uma mensagem antes de enviar.'));
        return Promise.resolve();
      }

      setError(null);
      setPendingUserMessage(buildPendingUserMessage(trimmed, attachments));
      const streamState = createStreamUiState();
      const agencySteps: ConversationAgencyStep[] = [];
      setStreaming({ text: '', toolCalls: [], parts: [], agencySteps: [] });

      return new Promise<void>((resolve) => {
        let settled = false;
        const settle = () => {
          if (settled) return;
          settled = true;
          if (subscriptionRef.current?.id === streamId) {
            subscriptionRef.current = null;
          }
          void Promise.all([
            utils.conversationRouter.queryConversationById.invalidate({ id: conversationId }),
            utils.conversationRouter.queryConversations.invalidate(),
          ]).finally(() => {
            if (streamIdRef.current === streamId) setPendingUserMessage(null);
            if (streamIdRef.current === streamId) setStreaming(null);
            resolve();
          });
        };

        const sub = trpcClient.messageRouter.generateConversationStream.subscribe(
          { conversationId, userPrompt: trimmed, attachments, ...(agentId ? { agentId } : {}), ...(context ? { context } : {}) },
          {
            onData: (part) => {
              if (!part || typeof part !== 'object') return;
              const p = part as { type?: string } & Record<string, unknown>;
              if (p.type === 'conversation-created') return;
              if (p.type === 'conversation-title-updated') {
                void utils.conversationRouter.queryConversationById.invalidate({ id: conversationId });
                void utils.conversationRouter.queryConversations.invalidate();
                return;
              }
              if (p.type === 'step-start') {
                const parsed = parseStreamUiEvent(p);
                if (parsed && parsed.type !== 'error') reduceParsedStreamUiEvent(streamState, parsed);
                upsertAgencyStep(agencySteps, p, 'run');
              } else if (p.type === 'step-done') {
                upsertAgencyStep(agencySteps, p, 'done');
              } else if (p.type === 'quality-gate-result') {
                upsertAgencyStep(agencySteps, p, p.passed === false ? 'error' : 'done');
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
                p.type === 'tool-output-denied'
              ) {
                const parsed = parseStreamUiEvent(p);
                if (parsed && parsed.type !== 'error') reduceParsedStreamUiEvent(streamState, parsed);
              } else if (p.type === 'error') {
                const parsed = parseStreamUiEvent(p);
                setError(new Error(formatStreamRecoveryMessage(parsed?.type === 'error' ? parsed.message : 'Erro na geração')));
                settle();
                return;
              } else {
                return;
              }
              setStreaming({
                text: streamState.text,
                toolCalls: streamState.toolCalls.map(toAgentToolCall),
                parts: streamState.parts.map(toAgentPart),
                agencySteps: [...agencySteps],
              });
            },
            onError: (err: unknown) => {
              setError(new Error(formatStreamRecoveryMessage(extractStreamErrorMessage(err))));
              settle();
            },
            onComplete: () => {
              settle();
            },
          },
        );
        if (settled) {
          sub.unsubscribe();
        } else {
          subscriptionRef.current = { id: streamId, unsubscribe: () => sub.unsubscribe(), resolve: settle };
        }
      });
    },
    [agentId, cancel, context, conversationId, utils],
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

function buildPendingUserMessage(userPrompt: string, attachments?: Array<{ id: string; name: string; mimeType: string; size: number }>): ConversationMessage {
  return {
    id: `pending-${Date.now()}` as ConversationMessage['id'],
    role: MessageRole.USER,
    content: [{ type: 'text', text: userPrompt }],
    attachments,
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
    .map((part) => (part.type === 'text' ? part.text : (part.name ?? part.url ?? '')))
    .join(' ')
    .trim();
}

function toAgentToolCall(toolCall: StreamUiToolCall): AgentMsgToolCall {
  return {
    id: toolCall.id,
    name: toolCall.name,
    input: toolCall.input,
    out: toolCall.out,
    status: inferToolStatus(toolCall.out),
    errorMessage: inferToolErrorMessage(toolCall.out),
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
    returnToStepId: typeof part.returnToStepId === 'string' ? part.returnToStepId : existing?.returnToStepId,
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
