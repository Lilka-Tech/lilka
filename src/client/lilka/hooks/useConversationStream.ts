import { useCallback, useEffect, useRef, useState } from 'react';
import { trpc, trpcClient } from '@/client/lilka/service';
import { stripInlineReasoningTags } from '@/client/lilka/utils/reasoningText';
import type { ConversationMessageInput } from '@/server/lilka/conversations/domain/dtos/conversation.dto';
import type { AgentMsgToolCall } from '../components/molecules/AgentMsg';

export type ConversationMessage = ConversationMessageInput;

export interface ConversationStreamingState {
  /** Accumulated assistant text (token-by-token). */
  text: string;
  /** Tool calls emitted so far, normalized to chat-display shape. */
  toolCalls: AgentMsgToolCall[];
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
   * Agent uuid. Kept on the options for call-site compatibility but unused:
   * `conversationRouter.streamAssistantReply` derives the agent from the
   * conversation's `targetId`.
   */
  agentId?: string;
  /**
   * Legacy prop from the task-based `messageRouter.stream` flow. The new
   * conversation-scoped subscription does not need a task id; kept optional
   * to avoid breaking call sites while the client rewires.
   */
  taskId?: string;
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
 * useConversationStream — consumes `conversationRouter.streamAssistantReply`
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
export function useConversationStream({ conversationId }: UseConversationStreamOptions): UseConversationStreamReturn {
  const utils = trpc.useUtils();
  const conversation = trpc.conversationRouter.queryConversationById.useQuery({ id: conversationId });

  const [streaming, setStreaming] = useState<ConversationStreamingState | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const subscriptionRef = useRef<{ unsubscribe: () => void } | null>(null);

  useEffect(() => {
    return () => subscriptionRef.current?.unsubscribe();
  }, []);

  const cancel = useCallback(() => {
    subscriptionRef.current?.unsubscribe();
    subscriptionRef.current = null;
    setStreaming(null);
  }, []);

  const send = useCallback(
    (userPrompt: string, attachments?: Array<{ id: string; name: string; mimeType: string; size: number }>) => {
      const trimmed = userPrompt.trim();
      if (!trimmed) {
        setError(new Error('Prompt vazio: digite uma mensagem antes de enviar.'));
        return Promise.resolve();
      }

      setError(null);
      const accumulator: ConversationStreamingState = { text: '', toolCalls: [], agencySteps: [] };
      let rawText = '';
      setStreaming({ ...accumulator });

      return new Promise<void>((resolve) => {
        let settled = false;
        const settle = () => {
          if (settled) return;
          settled = true;
          subscriptionRef.current = null;
          setStreaming(null);
          utils.conversationRouter.queryConversationById.invalidate({ id: conversationId });
          utils.conversationRouter.queryConversations.invalidate();
          resolve();
        };

        const sub = trpcClient.conversationRouter.streamAssistantReply.subscribe(
          { conversationId, userPrompt: trimmed, attachments },
          {
            onData: (part) => {
              if (!part || typeof part !== 'object') return;
              const p = part as { type?: string } & Record<string, unknown>;
              if (p.type === 'text-delta') {
                const text = (p as { text?: string }).text ?? (p as { textDelta?: string }).textDelta ?? (p as { delta?: string }).delta ?? '';
                if (!text) return;
                rawText += text;
                accumulator.text = stripInlineReasoningTags(rawText);
              } else if (p.type === 'tool-call') {
                accumulator.toolCalls.push({
                  name: typeof p.toolName === 'string' ? p.toolName : typeof p.name === 'string' ? p.name : 'tool',
                  input: serializePayload(p.input ?? p.args ?? {}),
                });
              } else if (p.type === 'tool-result') {
                const name = typeof p.toolName === 'string' ? p.toolName : typeof p.name === 'string' ? p.name : 'tool';
                const output = serializePayload(p.output ?? p.result ?? '');
                const match = [...accumulator.toolCalls].reverse().find((toolCall) => toolCall.name === name && !toolCall.out);
                if (match) match.out = output;
                else accumulator.toolCalls.push({ name, input: '', out: output });
              } else if (p.type === 'step-start') {
                upsertAgencyStep(accumulator, p, 'run');
              } else if (p.type === 'step-done') {
                upsertAgencyStep(accumulator, p, 'done');
              } else if (p.type === 'quality-gate-result') {
                upsertAgencyStep(accumulator, p, p.passed === false ? 'error' : 'done');
              } else {
                return;
              }
              setStreaming({ text: accumulator.text, toolCalls: [...accumulator.toolCalls], agencySteps: [...accumulator.agencySteps] });
            },
            onError: (err: unknown) => {
              setError(new Error(extractStreamErrorMessage(err)));
              settle();
            },
            onComplete: () => {
              settle();
            },
          },
        );
        subscriptionRef.current = sub;
      });
    },
    [conversationId, utils],
  );

  return {
    messages: conversation.data?.messages ?? [],
    streaming,
    error,
    isLoading: conversation.isLoading,
    send,
    cancel,
  };
}

function upsertAgencyStep(accumulator: ConversationStreamingState, part: Record<string, unknown>, status: ConversationAgencyStep['status']): void {
  const id = typeof part.stepId === 'string' ? part.stepId : typeof part.stepName === 'string' ? part.stepName : 'step';
  const name = typeof part.stepName === 'string' ? part.stepName : id;
  const existing = accumulator.agencySteps.find((step) => step.id === id);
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

  for (const step of accumulator.agencySteps) {
    if (status === 'run' && step.status === 'run' && step.id !== id) {
      step.status = 'done';
    }
  }

  if (existing) {
    Object.assign(existing, next);
    return;
  }
  accumulator.agencySteps.push(next);
}

function serializePayload(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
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
