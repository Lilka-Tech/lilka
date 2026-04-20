import { useCallback, useRef, useState } from 'react';
import { type StreamTrackingState, useStreamEventHandler } from '@/client/lilka/hooks/useStreamEventHandler';
import { trpc } from '@/client/lilka/service';
import type { ChatMessageWithChunks } from '@/client/lilka/types';
import { executeStream, type StreamController } from '@/client/lilka/utils/stream';
import type { EntitySelection } from '../types';

function formatErrorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('Failed to fetch') || msg.includes('Network error')) {
    return 'Connection error. Check if the server is running.';
  }
  if (msg.includes('Agent model not found') || msg.includes('model not found')) {
    return 'This agent has no model configured. Edit the agent and select a model.';
  }
  if (msg.includes('timeout') || msg.includes('Timeout') || msg.includes('ETIMEDOUT')) {
    return 'Request timed out. Try again.';
  }
  return msg;
}

function buildMessageFromState(s: StreamTrackingState, prevTimestamp: Date | undefined): ChatMessageWithChunks {
  return {
    role: 'assistant',
    content: s.fullResponse,
    timestamp: prevTimestamp ?? new Date(),
    reasoning: s.reasoning || undefined,
    isReasoning: s.isReasoning,
    toolCalls: s.toolCallsList.length > 0 ? [...s.toolCallsList] : undefined,
    subagents: s.subagentsMap.size > 0 ? new Map(s.subagentsMap) : undefined,
    parts: [...s.parts],
  };
}

interface AgencyStepContext {
  stepKey: string;
  agentName: string;
  agentInput: string;
}

export function useAgencyChat() {
  const [messages, setMessages] = useState<ChatMessageWithChunks[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [selection, setSelection] = useState<EntitySelection | null>(null);
  const taskIdRef = useRef<string | null>(null);
  const stepContextRef = useRef<AgencyStepContext | null>(null);

  const createTask = trpc.tasksRouter.createTask.useMutation();
  const streamControllerRef = useRef<StreamController | null>(null);

  const agencyQuery = trpc.agencyRouter.queryAgencyById.useQuery(
    { id: selection?.id ?? '' },
    {
      enabled: selection?.type === 'agency' && !!selection?.id,
    },
  );

  const updateAssistantMessage = useCallback((s: StreamTrackingState) => {
    setMessages((prev) => {
      const lastMsg = prev[prev.length - 1];
      const stepCtx = stepContextRef.current;

      if (stepCtx) {
        if (lastMsg?.role === 'assistant' && !lastMsg.isError && lastMsg.stepKey === stepCtx.stepKey) {
          const msgData = buildMessageFromState(s, lastMsg.timestamp);
          return [...prev.slice(0, -1), { ...msgData, agentName: stepCtx.agentName, agentInput: stepCtx.agentInput, stepKey: stepCtx.stepKey }];
        }
        return prev;
      }

      const prevTimestamp = lastMsg?.role === 'assistant' && !lastMsg.isError ? lastMsg.timestamp : undefined;
      const msgData = buildMessageFromState(s, prevTimestamp);
      if (lastMsg?.role === 'assistant' && !lastMsg.isError) {
        return [...prev.slice(0, -1), msgData];
      }
      return [...prev, msgData];
    });
  }, []);

  const streamHandler = useStreamEventHandler({
    onUpdate: updateAssistantMessage,
  });

  const addErrorMessage = useCallback((err: unknown) => {
    const errorText = formatErrorMessage(err);
    setMessages((prev) => [...prev, { role: 'assistant' as const, content: errorText, timestamp: new Date(), isError: true }]);
  }, []);

  const sendMessage = useCallback(
    async (prompt: string, activeFilePath?: string | null) => {
      if (!selection || !prompt.trim()) return;

      setMessages((prev) => [...prev, { role: 'user', content: prompt, timestamp: new Date() }]);
      setIsStreaming(true);

      try {
        if (selection.type === 'agent') {
          if (!taskIdRef.current) {
            const task = await createTask.mutateAsync({ type: 'raw' });
            if (!task) throw new Error('Task creation failed');
            taskIdRef.current = task.id;
          }

          streamHandler.reset();
          streamControllerRef.current = executeStream({
            input: {
              taskId: taskIdRef.current,
              userPrompt: prompt,
              agentId: selection.id,
              ...(activeFilePath ? { context: { currentPath: activeFilePath } } : {}),
            },
            onChunk: streamHandler.handleChunk,
            onStreamEvent: streamHandler.handleStreamEvent,
            onSubagentEvent: streamHandler.handleSubagentEvent,
            onError: (err) => addErrorMessage(err),
          });

          if (streamControllerRef.current?.promise) {
            await streamControllerRef.current.promise;
          }
        } else {
          const agency = agencyQuery.data;
          if (!agency) {
            addErrorMessage(new Error('Agency data not loaded yet.'));
            return;
          }

          const task = await createTask.mutateAsync({ type: 'agency', agencyId: selection.id });
          if (!task) {
            addErrorMessage(new Error('Task creation failed.'));
            return;
          }
          type AgencyStep = NonNullable<NonNullable<typeof agency>['steps']>[number];
          const steps = [...(agency.steps ?? [])].filter((s: AgencyStep) => s.agent).sort((a: AgencyStep, b: AgencyStep) => (a.order ?? 0) - (b.order ?? 0));

          if (steps.length === 0) {
            addErrorMessage(new Error('This agency has no steps with agents configured.'));
            return;
          }

          let currentInput = prompt;
          for (const step of steps) {
            const agent = step.agent;
            if (!agent) continue;
            const agentName = agent.name || step.name || 'Agent';
            const stepKey = crypto.randomUUID();
            const stepInput = currentInput;

            streamHandler.reset();
            stepContextRef.current = { stepKey, agentName, agentInput: stepInput };

            setMessages((prev) => [
              ...prev,
              {
                role: 'assistant' as const,
                content: '',
                timestamp: new Date(),
                agentName,
                agentInput: stepInput,
                stepKey,
                parts: [],
              },
            ]);

            streamControllerRef.current = executeStream({
              input: {
                taskId: task.id,
                userPrompt: stepInput,
                agentId: agent.id,
                ...(activeFilePath ? { context: { currentPath: activeFilePath } } : {}),
              },
              onChunk: streamHandler.handleChunk,
              onStreamEvent: streamHandler.handleStreamEvent,
              onSubagentEvent: streamHandler.handleSubagentEvent,
              onError: (err) => addErrorMessage(err),
            });

            if (streamControllerRef.current?.promise) {
              await streamControllerRef.current.promise;
            }

            const trimmed = streamHandler.stateRef.current.fullResponse.trim();
            if (!trimmed) {
              addErrorMessage(new Error(`O step "${agentName}" não produziu texto de saída — os steps seguintes foram pulados.`));
              break;
            }
            currentInput = trimmed;
          }
          stepContextRef.current = null;
        }
      } catch (err) {
        addErrorMessage(err);
      } finally {
        stepContextRef.current = null;
        streamControllerRef.current = null;
        setIsStreaming(false);
      }
    },
    [selection, agencyQuery.data, createTask, streamHandler, addErrorMessage],
  );

  const clearMessages = useCallback(() => {
    setMessages([]);
    taskIdRef.current = null;
  }, []);

  const stopGeneration = useCallback(() => {
    streamControllerRef.current?.cancel();
  }, []);

  return {
    messages,
    isStreaming,
    selection,
    setSelection,
    sendMessage,
    clearMessages,
    stopGeneration,
  };
}
