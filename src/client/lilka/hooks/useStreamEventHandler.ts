import { useCallback, useRef } from 'react';
import type { MessagePart, SubagentState, ToolCallState } from '../types';
import type { StreamEvent, SubagentStreamEvent } from '../utils/stream';
import {
  createStreamUiState,
  parseStreamUiEvent,
  reduceParsedStreamUiEvent,
  reduceStreamTextDelta,
  type StreamUiPart,
  type StreamUiState,
  type StreamUiToolCall,
} from '../utils/stream-event-state';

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
  const streamStateRef = useRef<StreamUiState>(createStreamUiState());

  const reset = useCallback(() => {
    stateRef.current = createInitialState();
    streamStateRef.current = createStreamUiState();
  }, []);

  const handleChunk = useCallback(
    (chunk: string) => {
      const s = stateRef.current;
      reduceStreamTextDelta(streamStateRef.current, chunk);
      syncStreamState(s, streamStateRef.current);
      onUpdate({ ...s });
    },
    [onUpdate],
  );

  const handleStreamEvent = useCallback(
    (event: StreamEvent) => {
      const s = stateRef.current;
      const parsed = parseStreamUiEvent(event);
      if (!parsed || parsed.type === 'error') return;
      reduceParsedStreamUiEvent(streamStateRef.current, parsed);
      syncStreamState(s, streamStateRef.current);
      if (parsed.type === 'tool-result') {
        const payload = parsed.rawEvent.result ?? parsed.rawEvent.output;
        if (payload && typeof payload === 'object' && 'entity' in (payload as Record<string, unknown>)) {
          onToolAction?.(payload);
        }
      }
      onUpdate({ ...s });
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
            toolCalls: [],
            dialogue: [],
          });
          break;
        case 'subagent-text-delta':
          {
            const existing = s.subagentsMap.get(event.subagentId);
            if (existing) existing.text += event.text || '';
          }
          break;
        case 'subagent-tool-call':
          {
            const existing = s.subagentsMap.get(event.subagentId);
            if (existing) {
              // ask_parent is surfaced separately via subagent-question/answer;
              // avoid double-rendering it as a plain tool call here.
              if (event.toolName !== 'ask_parent') {
                existing.toolCalls = existing.toolCalls ?? [];
                existing.toolCalls.push({ toolName: event.toolName, args: event.args, status: 'done' });
              }
            }
          }
          break;
        case 'subagent-question':
          {
            const existing = s.subagentsMap.get(event.subagentId);
            if (existing) {
              existing.dialogue = existing.dialogue ?? [];
              existing.dialogue.push({
                questionId: event.questionId,
                question: event.question,
                context: event.context,
                status: 'pending',
              });
            }
          }
          break;
        case 'subagent-answer':
          {
            const existing = s.subagentsMap.get(event.subagentId);
            if (existing) {
              existing.dialogue = existing.dialogue ?? [];
              const entry = existing.dialogue.find((d) => d.questionId === event.questionId);
              if (entry) {
                entry.answer = event.answer;
                entry.status = 'answered';
              } else {
                existing.dialogue.push({ questionId: event.questionId, question: '', answer: event.answer, status: 'answered' });
              }
            }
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

function syncStreamState(state: StreamTrackingState, streamState: StreamUiState): void {
  state.fullResponse = streamState.text;
  state.rawResponse = streamState.rawText;
  state.reasoning = streamState.reasoning;
  state.completedReasoning = streamState.completedReasoning;
  state.isReasoning = streamState.isReasoning;
  state.toolCallsList = streamState.toolCalls.map(toToolCallState);
  state.parts = streamState.parts.map(toMessagePart);
  state.currentReasoningPart = state.parts.findLast((part): part is MessagePart & { type: 'reasoning' } => part.type === 'reasoning' && part.isActive) ?? null;
  state.currentTextPart = state.parts.findLast((part): part is MessagePart & { type: 'text' } => part.type === 'text') ?? null;
}

function toToolCallState(toolCall: StreamUiToolCall): ToolCallState {
  return {
    id: toolCall.id,
    toolName: toolCall.name,
    startedAt: toolCall.startedAt,
    completedAt: toolCall.completedAt,
    resultStatus: toolCall.status,
    args: toolCall.rawInput ?? toolCall.input,
    result: toolCall.rawOutput ?? toolCall.out,
    status: toolCall.out === undefined ? 'calling' : 'done',
    ...(toolCall.children?.length ? { children: toolCall.children.map((child) => ({ ...child })) } : {}),
    ...(toolCall.logs?.length ? { logs: [...toolCall.logs] } : {}),
  };
}

function toMessagePart(part: StreamUiPart): MessagePart {
  if (part.type === 'tool-call') {
    return { type: 'tool-call', toolCall: toToolCallState(part.toolCall) };
  }
  if (part.type === 'reasoning') {
    return { type: 'reasoning', text: part.text, isActive: Boolean(part.isActive) };
  }
  if (part.type === 'activity') return { type: 'activity', activity: part.activity };
  if (part.type === 'a2ui') return { type: 'a2ui', messages: part.messages, errors: part.errors };
  return { type: 'text', text: part.text };
}
