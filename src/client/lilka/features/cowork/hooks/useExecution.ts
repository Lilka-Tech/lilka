import { useCallback, useRef, useState } from 'react';
import { config } from '@/client/lilka/config';
import { trpc } from '@/client/lilka/service';
import {
  type ErrorCallback,
  executeStream,
  type StreamCallback,
} from '@/client/lilka/utils/stream';

const { trpcUrl: TRPC_URL } = config;

interface UseExecutionOptions {
  agentId: string;
  onChunk?: StreamCallback;
  onError?: ErrorCallback;
  agencyId?: string;
  commandId?: string;
}

export function useExecution(options: UseExecutionOptions) {
  const { agentId, onChunk, onError, agencyId, commandId } = options;
  const [isExecuting, setIsExecuting] = useState(false);
  const createTask = trpc.tasksRouter.createTask.useMutation();
  const taskIdRef = useRef<string | null>(null);

  const execute = useCallback(
    async (input: string) => {
      if (!input) return;
      setIsExecuting(true);
      try {
        const type = commandId ? 'command' : agencyId ? 'agency' : 'raw';
        const task = await createTask.mutateAsync({
          type,
          ...(agencyId && { agencyId }),
          ...(commandId && { commandId }),
        });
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
    [agentId, agencyId, commandId, createTask, onChunk, onError],
  );

  return { execute, isExecuting };
}

export function useAgencyExecution(opts: {
  agencyId: string;
  agentId: string;
  onChunk?: StreamCallback;
  onError?: ErrorCallback;
}) {
  return useExecution({
    agentId: opts.agentId,
    agencyId: opts.agencyId,
    onChunk: opts.onChunk,
    onError: opts.onError,
  });
}

export function useCommandExecution(opts: {
  commandId: string;
  agentId: string;
  onChunk?: StreamCallback;
  onError?: ErrorCallback;
}) {
  return useExecution({
    agentId: opts.agentId,
    commandId: opts.commandId,
    onChunk: opts.onChunk,
    onError: opts.onError,
  });
}
