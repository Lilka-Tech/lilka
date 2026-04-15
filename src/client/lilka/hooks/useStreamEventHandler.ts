import { useCallback, useRef } from 'react';
import type { AppStreamToolResult } from '@/server/lilka/messages/domain/types/stream-events';
import type { MessagePart, SubagentState, ToolCallState } from '../types';
import type { StreamEvent, SubagentStreamEvent, ToolApprovalRequestEvent } from '../utils/stream';

export type { MessagePart, SubagentState, ToolCallState };

export interface PendingApproval {
  requestId: string;
  toolName: string;
  args: Record<string, unknown>;
}

export interface StreamTrackingState {
  fullResponse: string;
  reasoning: string;
  isReasoning: boolean;
  toolCallsList: ToolCallState[];
  subagentsMap: Map<string, SubagentState>;
  pendingApprovals: PendingApproval[];
  parts: MessagePart[];
  currentReasoningPart: (MessagePart & { type: 'reasoning' }) | null;
  currentTextPart: (MessagePart & { type: 'text' }) | null;
}

interface UseStreamEventHandlerOptions {
  onToolAction?: (result: AppStreamToolResult['result']) => void;
  onUpdate: (state: StreamTrackingState) => void;
}

function createInitialState(): StreamTrackingState {
  return {
    fullResponse: '',
    reasoning: '',
    isReasoning: false,
    toolCallsList: [],
    subagentsMap: new Map(),
    pendingApprovals: [],
    parts: [],
    currentReasoningPart: null,
    currentTextPart: null,
  };
}

/**
 * NOTE: Internal arrays (parts, toolCallsList) and the subagentsMap are mutated
 * in-place for performance during streaming. Each onUpdate call spreads the
 * top-level state object so React's setState can detect a new reference.
 */
export function useStreamEventHandler(options: UseStreamEventHandlerOptions) {
  const { onToolAction, onUpdate } = options;
  const stateRef = useRef<StreamTrackingState>(createInitialState());

  const reset = useCallback(() => {
    stateRef.current = createInitialState();
  }, []);

  const handleChunk = useCallback(
    (chunk: string) => {
      const s = stateRef.current;
      s.fullResponse += chunk;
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
        case 'reasoning-delta':
          s.reasoning += event.text || '';
          if (s.currentReasoningPart) {
            s.currentReasoningPart.text = s.reasoning;
          }
          onUpdate({ ...s });
          break;
        case 'reasoning-end':
          s.isReasoning = false;
          if (s.currentReasoningPart) {
            s.currentReasoningPart.isActive = false;
          }
          s.currentReasoningPart = null;
          onUpdate({ ...s });
          break;
        case 'tool-call': {
          const tc: ToolCallState = {
            toolName: event.toolName,
            args: event.args,
            status: 'calling',
          };
          s.toolCallsList.push(tc);
          s.parts.push({ type: 'tool-call', toolCall: tc });
          s.currentTextPart = null;
          s.currentReasoningPart = null;
          s.fullResponse = '';
          onUpdate({ ...s });
          break;
        }
        case 'tool-result': {
          const tc = s.toolCallsList.find(
            (t) => t.toolName === event.toolName && t.status === 'calling',
          );
          if (tc) {
            tc.result = event.result;
            tc.status = 'done';
          }
          if (
            event.result &&
            typeof event.result === 'object' &&
            'entity' in (event.result as Record<string, unknown>)
          ) {
            onToolAction?.(event.result);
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

  const handleToolApprovalRequest = useCallback(
    (event: ToolApprovalRequestEvent) => {
      const s = stateRef.current;
      s.pendingApprovals.push({
        requestId: event.requestId,
        toolName: event.toolName,
        args: event.args,
      });
      onUpdate({ ...s });
    },
    [onUpdate],
  );

  const resolveApproval = useCallback(
    (requestId: string) => {
      const s = stateRef.current;
      s.pendingApprovals = s.pendingApprovals.filter((a) => a.requestId !== requestId);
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
    handleToolApprovalRequest,
    resolveApproval,
  };
}
