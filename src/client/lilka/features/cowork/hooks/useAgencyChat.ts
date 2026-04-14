import { useCallback, useState } from 'react';
import { config } from '@/client/lilka/config';
import { trpc } from '@/client/lilka/service';
import type { ChatMessage } from '@/client/lilka/types';
import { executeStream } from '@/client/lilka/utils/stream';
import { createStreamParser, type StreamChunk } from '@/client/lilka/utils/stream-parser';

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
  const createTask = trpc.tasksRouter.createTask.useMutation();

  const sendMessage = useCallback(
    async (content: string) => {
      if (!agencyId || !content || !agencyQuery.data) return;

      setInput('');
      setMessages((prev) => [...prev, { role: 'user', content, timestamp: new Date() }]);
      setIsExecuting(true);

      try {
        const task = await createTask.mutateAsync({ type: 'agency', agencyId });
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
              taskId: task!.id,
              userPrompt: currentInput,
              agentId: step.agent!.id,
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
                {
                  role: 'agency',
                  content: `Erro: ${err.message}`,
                  timestamp: new Date(),
                  isError: true,
                },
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
    [agencyId, agencyQuery.data, createTask],
  );

  return { messages, input, setInput, isExecuting, sendMessage };
}
