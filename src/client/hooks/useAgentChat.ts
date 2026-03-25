import { useCallback, useRef, useState } from 'react';
import { config } from '../config';
import type { ChatMessage } from '../types';
import { trpc } from '../service';
import { executeStream } from '../utils/stream';
import { createStreamParser, type StreamChunk } from '../utils/stream-parser';

const { trpcUrl: TRPC_URL } = config;

export interface ChatMessageWithChunks extends ChatMessage {
  chunks?: StreamChunk[];
}

export interface UseAgentChatOptions {
  agentId: string;
}

export function useAgentChat(options: UseAgentChatOptions) {
  const { agentId } = options;
  const [messages, setMessages] = useState<ChatMessageWithChunks[]>([]);
  const [input, setInput] = useState('');
  const [isExecuting, setIsExecuting] = useState(false);
  const conversationIdRef = useRef<string | null>(null);

  const createConversation = trpc.conversationsRouter.createConversation.useMutation();

  const sendMessage = useCallback(
    async (content: string) => {
      if (!agentId || !content) return;

      setInput('');
      setMessages((prev) => [...prev, { role: 'user', content, timestamp: new Date() }]);
      setIsExecuting(true);

      try {
        // Create conversation lazily on first message
        if (!conversationIdRef.current) {
          const conversation = await createConversation.mutateAsync({});
          conversationIdRef.current = conversation.id;
        }

        const parser = createStreamParser();
        let fullResponse = '';

        await executeStream({
          trpcUrl: TRPC_URL,
          procedure: 'agentRouter.onExecute',
          input: {
            agentId,
            userPrompt: content,
            conversationId: conversationIdRef.current,
          },
          onChunk: (chunk) => {
            parser.addChunk(chunk);
            fullResponse += chunk;
            setMessages((prev) => {
              const lastMsg = prev[prev.length - 1];
              if (lastMsg?.role === 'assistant') {
                return [
                  ...prev.slice(0, -1),
                  { ...lastMsg, content: fullResponse, chunks: [...parser.chunks] },
                ];
              }
              return [
                ...prev,
                {
                  role: 'assistant',
                  content: fullResponse,
                  timestamp: new Date(),
                  chunks: [...parser.chunks],
                },
              ];
            });
          },
          onError: (err) => {
            setMessages((prev) => [
              ...prev,
              { role: 'assistant', content: `Erro: ${err.message}`, timestamp: new Date() },
            ]);
          },
        });
      } finally {
        setIsExecuting(false);
      }
    },
    [agentId, createConversation],
  );

  const resetChat = useCallback(() => {
    setMessages([]);
    conversationIdRef.current = null;
  }, []);

  return { messages, input, setInput, isExecuting, sendMessage, resetChat };
}
