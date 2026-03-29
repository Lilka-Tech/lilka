import { useCallback, useState } from 'react';
import { config } from '../config';
import type { ChatMessage } from '../types';
import { executeStream } from '../utils/stream';
import { createStreamParser, type StreamChunk } from '../utils/stream-parser';

const { trpcUrl: TRPC_URL } = config;

export interface UseAgencyChatOptions {
  agencyId: string;
}

export interface AgencyChatMessage extends ChatMessage {
  chunks?: StreamChunk[];
  isError?: boolean;
}

export function useAgencyChat(options: UseAgencyChatOptions) {
  const { agencyId } = options;
  const [messages, setMessages] = useState<AgencyChatMessage[]>([]);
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
