import { useCallback, useState } from 'react';
import { config } from '../config';
import type { ChatMessage } from '../types';
import { executeStream } from '../utils/stream';
import { createStreamParser, type StreamChunk } from '../utils/stream-parser';

const { trpcUrl: TRPC_URL } = config;

export interface UseAgencyExecutionOptions {
  agencyId: string;
  onChunk?: (chunk: string) => void;
  onError?: (error: Error) => void;
}

export function useAgencyExecution(options: UseAgencyExecutionOptions) {
  const { agencyId, onChunk, onError } = options;
  const [isExecuting, setIsExecuting] = useState(false);

  const execute = useCallback(
    async (input: string) => {
      if (!agencyId || !input) return;

      setIsExecuting(true);

      try {
        await executeStream({
          trpcUrl: TRPC_URL,
          procedure: 'agencyRouter.executeAgency',
          input: { agencyId, input },
          onChunk,
          onError,
        });
      } finally {
        setIsExecuting(false);
      }
    },
    [agencyId, onChunk, onError],
  );

  return { execute, isExecuting };
}

export interface UseChatOptions {
  agencyId: string;
}

export interface ChatMessageWithChunks extends ChatMessage {
  chunks?: StreamChunk[];
}

export function useChat(options: UseChatOptions) {
  const { agencyId } = options;
  const [messages, setMessages] = useState<ChatMessageWithChunks[]>([]);
  const [input, setInput] = useState('');
  const [isExecuting, setIsExecuting] = useState(false);

  const sendMessage = useCallback(
    async (content: string) => {
      if (!agencyId || !content) return;

      setInput('');
      setMessages((prev) => [...prev, { role: 'user', content, timestamp: new Date() }]);
      setIsExecuting(true);

      const parser = createStreamParser();
      let fullResponse = '';

      try {
        await executeStream({
          trpcUrl: TRPC_URL,
          procedure: 'agencyRouter.executeAgency',
          input: { agencyId, input: content },
          onChunk: (chunk) => {
            parser.addChunk(chunk);
            fullResponse += chunk;
            setMessages((prev) => {
              const lastMsg = prev[prev.length - 1];
              if (lastMsg?.role === 'agency') {
                return [
                  ...prev.slice(0, -1),
                  { ...lastMsg, content: fullResponse, chunks: parser.chunks },
                ];
              }
              return [
                ...prev,
                {
                  role: 'agency',
                  content: fullResponse,
                  timestamp: new Date(),
                  chunks: parser.chunks,
                },
              ];
            });
          },
          onError: (err) => {
            setMessages((prev) => [
              ...prev,
              { role: 'agency', content: `Erro: ${err.message}`, timestamp: new Date() },
            ]);
          },
        });
      } finally {
        setIsExecuting(false);
      }
    },
    [agencyId],
  );

  return { messages, input, setInput, isExecuting, sendMessage };
}
