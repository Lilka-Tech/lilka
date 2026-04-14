import { useCallback, useRef, useState } from 'react';
import {
  type PendingApproval,
  type StreamTrackingState,
  useStreamEventHandler,
} from '@/client/lilka/hooks/useStreamEventHandler';
import { trpc } from '@/client/lilka/service';
import type {
  ChatMessageWithChunks,
  MessagePart,
  SubagentState,
  ToolCallState,
} from '@/client/lilka/types';
import { executeStream } from '@/client/lilka/utils/stream';
import type { AppStreamToolResult } from '@/server/lilka/messages/domain/types/stream-events';

export type { ChatMessageWithChunks, MessagePart, PendingApproval, SubagentState, ToolCallState };

export interface UseAgentChatOptions {
  agentId: string;
  currentPath?: string;
  onToolAction?: (result: AppStreamToolResult['result']) => void;
  onToolComplete?: (toolName: string) => void;
}

function formatErrorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);

  if (msg.includes('Failed to fetch') || msg.includes('Network error')) {
    return 'Erro de conexão. Verifique se o servidor está rodando.';
  }
  if (msg.includes('Agent model not found') || msg.includes('model not found')) {
    return 'Este agente não tem um modelo configurado. Edite o agente e selecione um modelo.';
  }
  if (msg.includes('not supported')) {
    return `Provedor não suportado: ${msg}`;
  }
  if (
    msg.includes('timeout') ||
    msg.includes('Timeout') ||
    msg.includes('ETIMEDOUT') ||
    msg.includes('ECONNABORTED') ||
    msg.includes('network socket disconnected') ||
    msg.includes('aborted')
  ) {
    return 'A requisição excedeu o tempo limite. O servidor pode estar sobrecarregado ou a resposta era muito longa. Tente novamente.';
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

export function useAgentChat(options: UseAgentChatOptions) {
  const { agentId, currentPath, onToolAction, onToolComplete } = options;
  const [messages, setMessages] = useState<ChatMessageWithChunks[]>([]);
  const [input, setInput] = useState('');
  const [isExecuting, setIsExecuting] = useState(false);
  const [pendingApprovals, setPendingApprovals] = useState<PendingApproval[]>([]);
  const taskIdRef = useRef<string | null>(null);

  const createTask = trpc.tasksRouter.createTask.useMutation();
  const respondToApprovalMutation = trpc.messageRouter.respondToToolApproval.useMutation();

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
    setPendingApprovals([...s.pendingApprovals]);
  }, []);

  const streamHandler = useStreamEventHandler({
    onToolAction,
    onUpdate: updateAssistantMessage,
  });

  const addErrorMessage = useCallback((err: unknown) => {
    const errorText = formatErrorMessage(err);
    setMessages((prev) => {
      const lastMsg = prev[prev.length - 1];
      if (lastMsg?.role === 'assistant' && !lastMsg.isError && lastMsg.content?.trim()) {
        const parts = lastMsg.parts ? [...lastMsg.parts] : [];
        return [
          ...prev.slice(0, -1),
          {
            ...lastMsg,
            parts,
          },
          { role: 'assistant' as const, content: errorText, timestamp: new Date(), isError: true },
        ];
      }
      if (lastMsg?.role === 'assistant' && !lastMsg.isError) {
        return [
          ...prev.slice(0, -1),
          {
            role: 'assistant' as const,
            content: errorText,
            timestamp: lastMsg.timestamp,
            isError: true,
          },
        ];
      }
      return [
        ...prev,
        { role: 'assistant' as const, content: errorText, timestamp: new Date(), isError: true },
      ];
    });
  }, []);

  const sendMessage = useCallback(
    async (content: string) => {
      if (!agentId || !content) return;

      setInput('');
      setMessages((prev) => [...prev, { role: 'user', content, timestamp: new Date() }]);
      setIsExecuting(true);
      streamHandler.reset();

      try {
        if (!taskIdRef.current) {
          const task = await createTask.mutateAsync({ type: 'raw' });
          taskIdRef.current = task!.id;
        }

        await executeStream({
          input: {
            taskId: taskIdRef.current,
            userPrompt: content,
            agentId,
            ...(currentPath ? { context: { currentPath } } : {}),
          },
          onChunk: streamHandler.handleChunk,
          onStreamEvent: streamHandler.handleStreamEvent,
          onSubagentEvent: streamHandler.handleSubagentEvent,
          onToolApprovalRequest: streamHandler.handleToolApprovalRequest,
          onError: (err) => addErrorMessage(err),
        });
      } catch (err) {
        addErrorMessage(err);
      } finally {
        setIsExecuting(false);
      }
    },
    [agentId, currentPath, createTask, addErrorMessage, streamHandler],
  );

  const respondToApproval = useCallback(
    async (requestId: string, approved: boolean) => {
      if (!taskIdRef.current) {
        console.error('Failed to respond to tool approval: no active taskId');
        return;
      }
      try {
        await respondToApprovalMutation.mutateAsync({
          requestId,
          approved,
          taskId: taskIdRef.current,
        });
        streamHandler.resolveApproval(requestId);
      } catch (err) {
        console.error('Failed to respond to tool approval:', err);
      }
    },
    [respondToApprovalMutation, streamHandler],
  );

  const resetChat = useCallback(() => {
    setMessages([]);
    setPendingApprovals([]);
    taskIdRef.current = null;
  }, []);

  return {
    messages,
    input,
    setInput,
    isExecuting,
    sendMessage,
    resetChat,
    pendingApprovals,
    respondToApproval,
  };
}
