import { useCallback, useRef } from 'react';
import type { MessagePart, SubagentState, ToolCallState } from '../types';
import { stripInlineReasoningTags } from '../utils/reasoningText';
import type { StreamEvent, SubagentStreamEvent } from '../utils/stream';

export type { MessagePart, SubagentState, ToolCallState };

export interface StreamTrackingState {
  fullResponse: string;
  rawResponse: string;
  reasoning: string;
  completedReasoning: string;
  isReasoning: boolean;
  toolCallsList: ToolCallState[];
  subagentsMap: Map<string, SubagentState>;
  parts: MessagePart[];
  currentReasoningPart: (MessagePart & { type: 'reasoning' }) | null;
  currentTextPart: (MessagePart & { type: 'text' }) | null;
}

interface UseStreamEventHandlerOptions {
  onToolAction?: (result: unknown) => void;
  onUpdate: (state: StreamTrackingState) => void;
}

function createInitialState(): StreamTrackingState {
  return {
    fullResponse: '',
    rawResponse: '',
    reasoning: '',
    completedReasoning: '',
    isReasoning: false,
    toolCallsList: [],
    subagentsMap: new Map(),
    parts: [],
    currentReasoningPart: null,
    currentTextPart: null,
  };
}

export function useStreamEventHandler(options: UseStreamEventHandlerOptions) {
  const { onToolAction, onUpdate } = options;
  const stateRef = useRef<StreamTrackingState>(createInitialState());

  const reset = useCallback(() => {
    stateRef.current = createInitialState();
  }, []);

  const handleChunk = useCallback(
    (chunk: string) => {
      const s = stateRef.current;
      s.rawResponse += chunk;
      s.fullResponse = stripInlineReasoningTags(s.rawResponse);
      closeReasoningPart(s);
      if (s.currentTextPart) {
        s.currentTextPart.text = s.fullResponse;
      } else {
        s.currentTextPart = { type: 'text', text: s.fullResponse };
        s.parts.push(s.currentTextPart);
      }
      onUpdate({ ...s });
    },
    [onUpdate],
  );

  const handleStreamEvent = useCallback(
    (event: StreamEvent) => {
      const s = stateRef.current;
      switch (event.type) {
        case 'reasoning-start':
          closeReasoningPart(s);
          s.isReasoning = true;
          s.currentReasoningPart = { type: 'reasoning', text: '', isActive: true };
          s.parts.push(s.currentReasoningPart);
          s.currentTextPart = null;
          onUpdate({ ...s });
          break;
        case 'reasoning-delta': {
          const e = event as { text?: string; textDelta?: string; delta?: string };
          const text = e.text ?? e.textDelta ?? e.delta ?? '';
          if (!s.currentReasoningPart) {
            s.isReasoning = true;
            s.currentReasoningPart = { type: 'reasoning', text: '', isActive: true };
            s.parts.push(s.currentReasoningPart);
          }
          const delta = extractReasoningDelta(s, text);
          if (delta) {
            s.reasoning += delta;
            s.currentReasoningPart.text += delta;
          }
          onUpdate({ ...s });
          break;
        }
        case 'reasoning-end':
          closeReasoningPart(s);
          onUpdate({ ...s });
          break;
        case 'tool-call': {
          closeReasoningPart(s);
          const e = event as { args?: unknown; input?: unknown; id?: string; toolCallId?: string };
          const id = e.toolCallId ?? e.id;
          const tc: ToolCallState = {
            ...(id ? { id } : {}),
            toolName: event.toolName,
            args: e.args ?? e.input,
            status: 'calling',
          } as ToolCallState;
          const existing = findToolCall(s, id, event.toolName, false);
          const rendered = existing ?? tc;
          if (existing) {
            existing.args = tc.args ?? existing.args;
            existing.status = existing.status === 'done' ? 'done' : tc.status;
          } else {
            s.toolCallsList.push(tc);
          }
          upsertToolCallPart(s, rendered, id, event.toolName);
          s.currentTextPart = null;
          s.fullResponse = '';
          s.rawResponse = '';
          onUpdate({ ...s });
          break;
        }
        case 'tool-result': {
          const e = event as { result?: unknown; output?: unknown; id?: string; toolCallId?: string };
          const id = e.toolCallId ?? e.id;
          const payload = e.result ?? e.output;
          const tc = findToolCall(s, id, event.toolName, true);
          if (tc) {
            tc.result = payload;
            tc.status = 'done';
          } else {
            s.toolCallsList.push({ ...(id ? { id } : {}), toolName: event.toolName, status: 'done', result: payload } as ToolCallState);
          }
          const rendered = tc ?? s.toolCallsList[s.toolCallsList.length - 1];
          upsertToolCallPart(s, rendered, id, event.toolName);
          if (payload && typeof payload === 'object' && 'entity' in (payload as Record<string, unknown>)) {
            onToolAction?.(payload);
          }
          onUpdate({ ...s });
          break;
        }
      }
    },
    [onUpdate, onToolAction],
  );

  const handleSubagentEvent = useCallback(
    (event: SubagentStreamEvent) => {
      const s = stateRef.current;
      switch (event.type) {
        case 'subagent-start':
          s.subagentsMap.set(event.subagentId, {
            id: event.subagentId,
            depth: event.depth,
            role: event.role || 'Subagent',
            text: '',
            status: 'running',
          });
          break;
        case 'subagent-text-delta':
          {
            const existing = s.subagentsMap.get(event.subagentId);
            if (existing) existing.text += event.text || '';
          }
          break;
        case 'subagent-done':
          {
            const existing = s.subagentsMap.get(event.subagentId);
            if (existing) {
              existing.status = 'done';
              existing.text = event.result || existing.text;
            }
          }
          break;
        case 'subagent-error':
          {
            const existing = s.subagentsMap.get(event.subagentId);
            if (existing) {
              existing.status = 'error';
              existing.text = event.error || 'Unknown error';
            }
          }
          break;
      }
      onUpdate({ ...s });
    },
    [onUpdate],
  );

  return {
    stateRef,
    reset,
    handleChunk,
    handleStreamEvent,
    handleSubagentEvent,
  };
}

function closeReasoningPart(state: StreamTrackingState): void {
  state.isReasoning = false;
  if (!state.currentReasoningPart) return;
  state.currentReasoningPart.isActive = false;
  if (state.currentReasoningPart.text) {
    state.completedReasoning += state.currentReasoningPart.text;
  }
  state.currentReasoningPart = null;
}

function extractReasoningDelta(state: StreamTrackingState, text: string): string {
  if (!text || !state.currentReasoningPart) return text;
  const currentText = state.currentReasoningPart.text;
  const fullSeenText = `${state.completedReasoning}${currentText}`;
  if (fullSeenText && text.startsWith(fullSeenText)) return text.slice(fullSeenText.length);
  if (currentText && text.startsWith(currentText)) return text.slice(currentText.length);
  if (state.completedReasoning && text.startsWith(state.completedReasoning)) return text.slice(state.completedReasoning.length);
  return text;
}

function findToolCall(
  state: StreamTrackingState,
  id: string | undefined,
  toolName: string,
  includeCompleted: boolean,
): (ToolCallState & { id?: string }) | undefined {
  return [...state.toolCallsList].reverse().find((toolCall) => {
    const withId = toolCall as ToolCallState & { id?: string };
    if (id) return withId.id === id;
    if (toolCall.toolName !== toolName) return false;
    return includeCompleted || toolCall.status === 'calling';
  }) as (ToolCallState & { id?: string }) | undefined;
}

function upsertToolCallPart(state: StreamTrackingState, toolCall: ToolCallState, id: string | undefined, toolName: string): void {
  const existing = [...state.parts]
    .reverse()
    .find(
      (part): part is MessagePart & { type: 'tool-call' } =>
        part.type === 'tool-call' && (id ? (part.toolCall as ToolCallState & { id?: string }).id === id : part.toolCall.toolName === toolName),
    );
  if (existing) {
    existing.toolCall = toolCall;
    return;
  }
  state.parts.push({ type: 'tool-call', toolCall });
}
