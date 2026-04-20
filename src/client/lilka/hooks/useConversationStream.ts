import { useCallback, useEffect, useRef, useState } from 'react';
import { trpc } from '@/client/lilka/service';
import { executeStream, type StreamController, type StreamEvent } from '@/client/lilka/utils/stream';
import type { ConversationMessageInput } from '@/server/lilka/conversations/domain/dtos/conversation.dto';
import type { AgentMsgToolCall } from '../components/molecules/AgentMsg';
import { toAgentMsgToolCall } from '../components/molecules/AgentMsg';

export type ConversationMessage = ConversationMessageInput;

export interface ConversationStreamingState {
  /** Accumulated assistant text (token-by-token). */
  text: string;
  /** Tool calls emitted so far, normalized to chat-display shape. */
  toolCalls: AgentMsgToolCall[];
}

export interface UseConversationStreamOptions {
  /** Conversation aggregate id (from `conversationRouter`). */
  conversationId: string;
  /** Agent uuid the message will be routed to. */
  agentId: string;
  /**
   * Existing task id to attach the stream to. The streaming subsystem
   * (`messageRouter.stream`) is task-based; the conversation aggregate doesn't
   * carry one yet, so callers must provide one (Round 3 will own creation).
   */
  taskId: string;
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
  /** Send a user prompt: persists user msg, opens the stream, persists final reply. */
  send: (userPrompt: string) => Promise<void>;
  /** Cancel the in-flight stream (no-op if nothing is streaming). */
  cancel: () => void;
}

/**
 * useConversationStream — combines the persisted conversation history
 * (`conversationRouter.queryConversationById`) with the live streaming output
 * from `messageRouter.stream`.
 *
 * Reuses `executeStream` (`utils/stream.ts`) so chunk normalisation
 * (text-delta variants, error mapping) stays in one place. The chat-shape
 * accumulator below is *not* a parser — it merely re-projects normalised
 * chunks into `AgentMsgToolCall` so AgentMsg can render without conversion.
 *
 * On stream completion the assistant message is persisted via
 * `conversationRouter.appendMessage`. The backend (`GenerateStreamUseCase`)
 * persists into its own task-based message store but does NOT touch the
 * conversation aggregate, so this client-side append is required.
 */
export function useConversationStream({ conversationId, agentId, taskId }: UseConversationStreamOptions): UseConversationStreamReturn {
  const utils = trpc.useUtils();
  const conversation = trpc.conversationRouter.queryConversationById.useQuery({ id: conversationId });
  const appendMessage = trpc.conversationRouter.appendMessage.useMutation({
    onSuccess: () => {
      utils.conversationRouter.queryConversationById.invalidate({ id: conversationId });
      utils.conversationRouter.queryConversations.invalidate();
    },
  });

  const [streaming, setStreaming] = useState<ConversationStreamingState | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const controllerRef = useRef<StreamController | null>(null);
  const startedAtRef = useRef<number | null>(null);

  // Cancel any in-flight stream when unmounting / changing conversation.
  useEffect(() => {
    return () => controllerRef.current?.cancel();
  }, []);

  const cancel = useCallback(() => {
    controllerRef.current?.cancel();
    controllerRef.current = null;
    setStreaming(null);
  }, []);

  const send = useCallback(
    async (userPrompt: string) => {
      const trimmed = userPrompt.trim();
      if (!trimmed) {
        setError(new Error('Prompt vazio: digite uma mensagem antes de enviar.'));
        return;
      }

      setError(null);

      // 1. Persist the user message immediately so the UI renders the bubble
      //    even if the stream takes a moment to start.
      await appendMessage.mutateAsync({
        conversationId,
        message: {
          role: 'user',
          content: trimmed,
          createdAt: new Date().toISOString(),
        },
      });

      // 2. Start the stream. Maintain a chat-shape accumulator.
      const accumulator: ConversationStreamingState = { text: '', toolCalls: [] };
      setStreaming({ ...accumulator });
      startedAtRef.current = Date.now();

      const controller = executeStream({
        input: { taskId, agentId, userPrompt: trimmed },
        onChunk: (chunk) => {
          accumulator.text += chunk;
          setStreaming({ text: accumulator.text, toolCalls: [...accumulator.toolCalls] });
        },
        onStreamEvent: (event: StreamEvent) => {
          if (event.type === 'tool-call') {
            const e = event as unknown as { toolName: string; args?: unknown; input?: unknown };
            accumulator.toolCalls.push(toAgentMsgToolCall({ toolName: e.toolName, args: e.args ?? e.input }));
            setStreaming({ text: accumulator.text, toolCalls: [...accumulator.toolCalls] });
          } else if (event.type === 'tool-result') {
            const e = event as unknown as { toolName: string; result?: unknown; output?: unknown };
            const payload = e.result ?? e.output;
            const target = [...accumulator.toolCalls].reverse().find((t) => t.name === e.toolName && t.out === undefined);
            if (target) {
              target.out = typeof payload === 'string' ? payload : safeJsonStringify(payload);
            }
            setStreaming({ text: accumulator.text, toolCalls: [...accumulator.toolCalls] });
          }
          // reasoning-* events are intentionally ignored here — chat surface
          // shows the final answer, not the chain-of-thought.
        },
        onError: (err) => {
          setError(err);
        },
      });
      controllerRef.current = controller;

      try {
        await controller.promise;
      } finally {
        controllerRef.current = null;
      }

      // 3. Persist the assistant message (only when we got something).
      if (accumulator.text || accumulator.toolCalls.length > 0) {
        const startedAt = startedAtRef.current ?? Date.now();
        await appendMessage.mutateAsync({
          conversationId,
          message: {
            role: 'assistant',
            content: accumulator.text,
            toolCalls: accumulator.toolCalls.length ? accumulator.toolCalls.map((t) => ({ name: t.name, input: t.input, output: t.out })) : undefined,
            durationMs: Date.now() - startedAt,
            createdAt: new Date().toISOString(),
          },
        });
      }

      setStreaming(null);
      startedAtRef.current = null;
    },
    [appendMessage, conversationId, agentId, taskId],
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

function safeJsonStringify(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}
