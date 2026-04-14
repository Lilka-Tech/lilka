import { useCallback, useRef, useState } from 'react';
import { config } from '@/client/lilka/config';
import {
  type StreamTrackingState,
  useStreamEventHandler,
} from '@/client/lilka/hooks/useStreamEventHandler';
import { trpc } from '@/client/lilka/service';
import type { ChatMessageWithChunks } from '@/client/lilka/types';
import { executeStream } from '@/client/lilka/utils/stream';
import type { EntitySelection } from '../components/organisms/RightSidebar/EntityPicker';

const { trpcUrl: TRPC_URL } = config;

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

function buildMessageFromState(
  s: StreamTrackingState,
  prevTimestamp: Date | undefined,
): ChatMessageWithChunks {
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

export function useAgencyChat() {
  const [messages, setMessages] = useState<ChatMessageWithChunks[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [selection, setSelection] = useState<EntitySelection | null>(null);
  const taskIdRef = useRef<string | null>(null);

  const createTask = trpc.tasksRouter.createTask.useMutation();

  const agencyQuery = trpc.agencyRouter.queryAgencyById.useQuery(selection?.id ?? '', {
    enabled: selection?.type === 'agency' && !!selection?.id,
  });

  // Stream handler for single-agent mode
  const updateAssistantMessage = useCallback((s: StreamTrackingState) => {
    setMessages((prev) => {
      const lastMsg = prev[prev.length - 1];
      const prevTimestamp =
        lastMsg?.role === 'assistant' && !lastMsg.isError ? lastMsg.timestamp : undefined;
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
    setMessages((prev) => [
      ...prev,
      { role: 'assistant' as const, content: errorText, timestamp: new Date(), isError: true },
    ]);
  }, []);

  const sendMessage = useCallback(
    async (prompt: string, activeFilePath?: string | null) => {
      if (!selection || !prompt.trim()) return;

      setMessages((prev) => [...prev, { role: 'user', content: prompt, timestamp: new Date() }]);
      setIsStreaming(true);

      try {
        if (selection.type === 'agent') {
          // Single agent streaming with full event handling
          if (!taskIdRef.current) {
            const task = await createTask.mutateAsync({ type: 'raw' });
            taskIdRef.current = task!.id;
          }

          streamHandler.reset();
          await executeStream({
            trpcUrl: TRPC_URL,
            procedure: 'messageRouter.stream',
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
        } else {
          // Agency mode: run steps sequentially
          const agency = agencyQuery.data;
          if (!agency) {
            addErrorMessage(new Error('Agency data not loaded yet.'));
            return;
          }

          const task = await createTask.mutateAsync({ type: 'agency', agencyId: selection.id });
          const steps = [...(agency.steps ?? [])]
            .filter((s: any) => s.agent)
            .sort((a: any, b: any) => (a.order ?? 0) - (b.order ?? 0));

          if (steps.length === 0) {
            addErrorMessage(new Error('This agency has no steps with agents configured.'));
            return;
          }

          let currentInput = prompt;
          for (const step of steps) {
            const agent = (step as any).agent;
            const agentName = agent?.name || step.name || 'Agent';

            let fullResponse = '';
            await executeStream({
              trpcUrl: TRPC_URL,
              procedure: 'messageRouter.stream',
              input: {
                taskId: task!.id,
                userPrompt: currentInput,
                agentId: agent.id,
                ...(activeFilePath ? { context: { currentPath: activeFilePath } } : {}),
              },
              onChunk: (chunk) => {
                fullResponse += chunk;
                setMessages((prev) => {
                  const lastMsg = prev[prev.length - 1];
                  if (
                    lastMsg?.role === 'assistant' &&
                    !lastMsg.isError &&
                    lastMsg.agentName === agentName
                  ) {
                    return [...prev.slice(0, -1), { ...lastMsg, content: fullResponse }];
                  }
                  return [
                    ...prev,
                    {
                      role: 'assistant' as const,
                      content: fullResponse,
                      timestamp: new Date(),
                      agentName,
                    },
                  ];
                });
              },
              onError: (err) => addErrorMessage(err),
            });

            currentInput = fullResponse;
          }
        }
      } catch (err) {
        addErrorMessage(err);
      } finally {
        setIsStreaming(false);
      }
    },
    [selection, agencyQuery.data, createTask, streamHandler, addErrorMessage],
  );

  const clearMessages = useCallback(() => {
    setMessages([]);
    taskIdRef.current = null;
  }, []);

  return {
    messages,
    isStreaming,
    selection,
    setSelection,
    sendMessage,
    clearMessages,
  };
}
