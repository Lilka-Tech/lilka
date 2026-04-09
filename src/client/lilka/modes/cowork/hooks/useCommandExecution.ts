import { useCallback, useRef, useState } from 'react';
import { config } from '@/client/lilka/config';
import { trpc } from '@/client/lilka/service';
import {
  type ErrorCallback,
  executeStream,
  type StreamCallback,
} from '@/client/lilka/utils/stream';

const { trpcUrl: TRPC_URL } = config;

export interface UseCommandExecutionOptions {
  commandId: string;
  agentId: string;
  onChunk?: StreamCallback;
  onError?: ErrorCallback;
}

export function useCommandExecution(options: UseCommandExecutionOptions) {
  const { commandId, agentId, onChunk, onError } = options;
  const [isExecuting, setIsExecuting] = useState(false);
  const createTask = trpc.tasksRouter.createTask.useMutation();
  const taskIdRef = useRef<string | null>(null);

  const execute = useCallback(
    async (input: string) => {
      if (!input) return;
      setIsExecuting(true);
      try {
        const task = await createTask.mutateAsync({ type: 'command', commandId });
        taskIdRef.current = task!.id;

        await executeStream({
          trpcUrl: TRPC_URL,
          procedure: 'messageRouter.stream',
          input: {
            taskId: taskIdRef.current,
            userPrompt: input,
            agentId,
          },
          onChunk,
          onError,
        });
      } finally {
        setIsExecuting(false);
      }
    },
    [commandId, agentId, createTask, onChunk, onError],
  );

  return { execute, isExecuting };
}
