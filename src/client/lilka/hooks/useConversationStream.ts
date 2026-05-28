import { useCallback, useEffect, useRef, useState } from 'react';
import { trpc, trpcClient } from '@/client/lilka/service';
import { stripInlineReasoningTags } from '@/client/lilka/utils/reasoningText';
import type { ConversationMessageInput } from '@/server/lilka/conversations/inbound/dtos/conversation.dto';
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
export function useConversationStream({ conversationId, agentId }: UseConversationStreamOptions): UseConversationStreamReturn {
  const utils = trpc.useUtils();
  const conversation = trpc.conversationRouter.queryConversationById.useQuery({ id: conversationId });

  const [streaming, setStreaming] = useState<ConversationStreamingState | null>(null);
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
      const accumulator: ConversationStreamingState = { text: '', toolCalls: [], parts: [], agencySteps: [] };
      let rawText = '';
      let completedReasoningText = '';
      let currentTextPart: (AgentMsgPart & { type: 'text' }) | null = null;
      let currentReasoningPart: (AgentMsgPart & { type: 'reasoning' }) | null = null;
      let currentAgentName: string | null = null;
      let currentStepName: string | null = null;
      setStreaming({ ...accumulator });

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
            if (streamIdRef.current === streamId) setStreaming(null);
            resolve();
          });
        };

        const sub = trpcClient.messageRouter.generateConversationStream.subscribe(
          { conversationId, userPrompt: trimmed, attachments, ...(agentId ? { agentId } : {}) },
          {
            onData: (part) => {
              if (!part || typeof part !== 'object') return;
              const p = part as { type?: string } & Record<string, unknown>;
              if (p.type === 'conversation-created') {
                return;
              }
              if (p.type === 'text-delta') {
                const text = (p as { text?: string }).text ?? (p as { textDelta?: string }).textDelta ?? (p as { delta?: string }).delta ?? '';
                if (!text) return;
                const previousText = accumulator.text;
                rawText += text;
                accumulator.text = stripInlineReasoningTags(rawText);
                appendTextPart(accumulator.text.slice(previousText.length), getPartAgentName(p) ?? currentAgentName, getPartStepName(p) ?? currentStepName);
              } else if (p.type === 'reasoning-start') {
                closeReasoningPart();
                currentTextPart = null;
                currentReasoningPart = {
                  type: 'reasoning',
                  text: '',
                  isActive: true,
                  agentName: getPartAgentName(p) ?? currentAgentName,
                  stepName: getPartStepName(p) ?? currentStepName,
                };
                accumulator.parts.push(currentReasoningPart);
              } else if (p.type === 'reasoning-delta' || p.type === 'reasoning') {
                const text = (p as { text?: string }).text ?? (p as { textDelta?: string }).textDelta ?? (p as { delta?: string }).delta ?? '';
                appendReasoningPart(text, getPartAgentName(p) ?? currentAgentName, getPartStepName(p) ?? currentStepName);
              } else if (p.type === 'reasoning-end') {
                closeReasoningPart();
              } else if (p.type === 'tool-call') {
                const agentName = getPartAgentName(p) ?? currentAgentName;
                const stepName = getPartStepName(p) ?? currentStepName;
                const toolCall: AgentMsgToolCall = {
                  id: getToolCallId(p),
                  name: typeof p.toolName === 'string' ? p.toolName : typeof p.name === 'string' ? p.name : 'tool',
                  input: serializePayload(p.input ?? p.args ?? {}),
                  agentName,
                  stepName,
                };
                const existingToolCall = findToolCall(toolCall.id, toolCall.name, false);
                const renderedToolCall = existingToolCall ?? toolCall;
                if (existingToolCall) {
                  existingToolCall.name = toolCall.name;
                  existingToolCall.input = toolCall.input || existingToolCall.input;
                  existingToolCall.agentName = agentName;
                  existingToolCall.stepName = stepName;
                } else {
                  accumulator.toolCalls.push(toolCall);
                }
                upsertToolCallPart(renderedToolCall, agentName, stepName);
                currentTextPart = null;
              } else if (p.type === 'tool-result' || p.type === 'tool-output-available' || p.type === 'tool-output-error' || p.type === 'tool-output-denied') {
                const id = getToolCallId(p);
                const name =
                  typeof p.toolName === 'string'
                    ? p.toolName
                    : typeof p.name === 'string'
                      ? p.name
                      : id
                        ? (accumulator.toolCalls.find((toolCall) => toolCall.id === id)?.name ?? 'tool')
                        : 'tool';
                const output =
                  p.type === 'tool-output-denied'
                    ? serializePayload({ error: 'Tool output denied' })
                    : p.type === 'tool-output-error'
                      ? serializePayload({ error: p.errorText ?? p.error ?? p.output ?? 'Tool output failed' })
                      : serializePayload(p.output ?? p.result ?? '');
                const match = findToolCall(id, name, true);
                if (match) match.out = output;
                else accumulator.toolCalls.push({ id, name, input: '', out: output });
                const partMatch = findToolCallPart(id, name);
                if (partMatch) partMatch.toolCall.out = output;
                else
                  accumulator.parts.push({
                    type: 'tool-call',
                    toolCall: { id, name, input: '', out: output, agentName: currentAgentName, stepName: currentStepName },
                  });
              } else if (p.type === 'step-start') {
                currentAgentName = getPartAgentName(p) ?? getPartStepName(p) ?? null;
                currentStepName = getPartStepName(p) ?? null;
                upsertAgencyStep(accumulator, p, 'run');
              } else if (p.type === 'step-done') {
                upsertAgencyStep(accumulator, p, 'done');
              } else if (p.type === 'quality-gate-result') {
                upsertAgencyStep(accumulator, p, p.passed === false ? 'error' : 'done');
              } else {
                return;
              }
              setStreaming({
                text: accumulator.text,
                toolCalls: [...accumulator.toolCalls],
                parts: [...accumulator.parts],
                agencySteps: [...accumulator.agencySteps],
              });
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
        if (settled) {
          sub.unsubscribe();
        } else {
          subscriptionRef.current = { id: streamId, unsubscribe: () => sub.unsubscribe(), resolve: settle };
        }

        function appendTextPart(text: string, agentName: string | null | undefined, stepName: string | null | undefined) {
          if (!text) return;
          closeReasoningPart();
          if (currentTextPart && currentTextPart.agentName === agentName && currentTextPart.stepName === stepName) {
            currentTextPart.text += text;
            return;
          }
          currentTextPart = { type: 'text', text, agentName, stepName };
          currentReasoningPart = null;
          accumulator.parts.push(currentTextPart);
        }

        function appendReasoningPart(text: string, agentName: string | null | undefined, stepName: string | null | undefined) {
          if (!currentReasoningPart || currentReasoningPart.agentName !== agentName || currentReasoningPart.stepName !== stepName) {
            closeReasoningPart();
            currentReasoningPart = { type: 'reasoning', text: '', isActive: true, agentName, stepName };
            currentTextPart = null;
            accumulator.parts.push(currentReasoningPart);
          }
          const delta = extractReasoningDelta(text);
          if (delta) currentReasoningPart.text += delta;
        }

        function closeReasoningPart() {
          if (!currentReasoningPart) return;
          currentReasoningPart.isActive = false;
          if (currentReasoningPart.text) completedReasoningText += currentReasoningPart.text;
          currentReasoningPart = null;
        }

        function extractReasoningDelta(text: string) {
          if (!text || !currentReasoningPart) return text;
          const currentText = currentReasoningPart.text;
          const fullSeenText = `${completedReasoningText}${currentText}`;
          if (fullSeenText && text.startsWith(fullSeenText)) return text.slice(fullSeenText.length);
          if (currentText && text.startsWith(currentText)) return text.slice(currentText.length);
          if (completedReasoningText && text.startsWith(completedReasoningText)) return text.slice(completedReasoningText.length);
          return text;
        }

        function findToolCall(id: string | undefined, name: string, includeCompleted: boolean) {
          return [...accumulator.toolCalls].reverse().find((toolCall) => {
            if (id) return toolCall.id === id;
            if (toolCall.name !== name) return false;
            return includeCompleted || !toolCall.out;
          });
        }

        function findToolCallPart(id: string | undefined, name: string) {
          return [...accumulator.parts]
            .reverse()
            .find(
              (messagePart): messagePart is AgentMsgPart & { type: 'tool-call' } =>
                messagePart.type === 'tool-call' && (id ? messagePart.toolCall.id === id : messagePart.toolCall.name === name),
            );
        }

        function upsertToolCallPart(toolCall: AgentMsgToolCall, agentName: string | null | undefined, stepName: string | null | undefined) {
          closeReasoningPart();
          const existingPart = findToolCallPart(toolCall.id, toolCall.name);
          if (existingPart) {
            existingPart.toolCall.name = toolCall.name;
            existingPart.toolCall.input = toolCall.input || existingPart.toolCall.input;
            existingPart.toolCall.agentName = agentName;
            existingPart.toolCall.stepName = stepName;
            return;
          }
          accumulator.parts.push({ type: 'tool-call', toolCall, agentName, stepName });
        }
      });
    },
    [agentId, cancel, conversationId, utils],
  );

  return {
    messages: ((conversation.data?.messages ?? []) as unknown) as ConversationMessage[],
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

function getPartAgentName(part: Record<string, unknown>): string | null {
  return typeof part.agentName === 'string' ? part.agentName : null;
}

function getPartStepName(part: Record<string, unknown>): string | null {
  return typeof part.stepName === 'string' ? part.stepName : null;
}

function getToolCallId(part: Record<string, unknown>): string | undefined {
  return typeof part.toolCallId === 'string' ? part.toolCallId : typeof part.id === 'string' ? part.id : undefined;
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
