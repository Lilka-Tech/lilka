import { useCallback, useRef } from 'react';
import type { MessagePart, SubagentState, ToolCallState } from '../types';
import { stripInlineReasoningTags } from '../utils/reasoningText';
import type { StreamEvent, SubagentStreamEvent } from '../utils/stream';

export type { MessagePart, SubagentState, ToolCallState };

export interface StreamTrackingState {
  fullResponse: string;
  rawResponse: string;
  reasoning: string;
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
          s.isReasoning = true;
          s.currentReasoningPart = { type: 'reasoning', text: '', isActive: true };
          s.parts.push(s.currentReasoningPart);
          s.currentTextPart = null;
          onUpdate({ ...s });
          break;
        case 'reasoning-delta': {
          const e = event as { text?: string; textDelta?: string; delta?: string };
          s.reasoning += e.text ?? e.textDelta ?? e.delta ?? '';
          if (s.currentReasoningPart) {
            s.currentReasoningPart.text = s.reasoning;
          }
          onUpdate({ ...s });
          break;
        }
        case 'reasoning-end':
          s.isReasoning = false;
          if (s.currentReasoningPart) {
            s.currentReasoningPart.isActive = false;
          }
          s.currentReasoningPart = null;
          onUpdate({ ...s });
          break;
        case 'tool-call': {
          const e = event as { args?: unknown; input?: unknown };
          const tc: ToolCallState = {
            toolName: event.toolName,
            args: e.args ?? e.input,
            status: 'calling',
          };
          s.toolCallsList.push(tc);
          s.parts.push({ type: 'tool-call', toolCall: tc });
          s.currentTextPart = null;
          s.currentReasoningPart = null;
          s.fullResponse = '';
          s.rawResponse = '';
          onUpdate({ ...s });
          break;
        }
        case 'tool-result': {
          const e = event as { result?: unknown; output?: unknown };
          const payload = e.result ?? e.output;
          const tc = s.toolCallsList.find((t) => t.toolName === event.toolName && t.status === 'calling');
          if (tc) {
            tc.result = payload;
            tc.status = 'done';
          }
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
