import { useCallback, useState } from 'react';
import { config } from '../config';
import { trpc } from '../service';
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

  const agencyQuery = trpc.agencyRouter.queryAgencyById.useQuery(agencyId, {
    enabled: !!agencyId,
  });
  const createConversation = trpc.conversationsRouter.createConversation.useMutation();

  const sendMessage = useCallback(
    async (content: string) => {
      if (!agencyId || !content || !agencyQuery.data) return;

      setInput('');
      setMessages((prev) => [...prev, { role: 'user', content, timestamp: new Date() }]);
      setIsExecuting(true);

      try {
        const conversation = await createConversation.mutateAsync({});
        const steps = [...(agencyQuery.data.steps ?? [])]
          .filter((s) => s.agent)
          .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

        let currentInput = content;

        for (const step of steps) {
          const parser = createStreamParser();
          let fullResponse = '';

          await executeStream({
            trpcUrl: TRPC_URL,
            procedure: 'messageRouter.stream',
            input: {
              agentId: step.agent!.id,
              conversationId: conversation.id,
              userPrompt: currentInput,
              agencyId,
              stepId: step.id,
            },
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
                  { role: 'agency', content: fullResponse, timestamp: new Date(), chunks: parser.chunks },
                ];
              });
            },
            onError: (err) => {
              setMessages((prev) => [
                ...prev,
                { role: 'agency', content: `Erro: ${err.message}`, timestamp: new Date(), isError: true },
              ]);
            },
          });

          currentInput = fullResponse;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setMessages((prev) => [
          ...prev,
          { role: 'agency', content: `Erro: ${msg}`, timestamp: new Date(), isError: true },
        ]);
      } finally {
        setIsExecuting(false);
      }
    },
    [agencyId, agencyQuery.data, createConversation],
  );

  return { messages, input, setInput, isExecuting, sendMessage };
}
