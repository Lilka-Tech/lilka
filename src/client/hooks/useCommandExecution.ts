import { useCallback, useState } from 'react';
import { config } from '../config';
import { executeStream } from '../utils/stream';

const { trpcUrl: TRPC_URL } = config;

export interface UseCommandExecutionOptions {
  commandId: string;
  onChunk?: (chunk: string) => void;
  onError?: (error: Error) => void;
}

export function useCommandExecution(options: UseCommandExecutionOptions) {
  const { commandId, onChunk, onError } = options;
  const [isExecuting, setIsExecuting] = useState(false);

  const execute = useCallback(
    async (input: string) => {
      if (!commandId || !input) return;
      setIsExecuting(true);
      try {
        await executeStream({
          trpcUrl: TRPC_URL,
          procedure: 'commandRouter.executeCommand',
          input: { commandId, input },
          onChunk,
          onError,
        });
      } finally {
        setIsExecuting(false);
      }
    },
    [commandId, onChunk, onError],
  );

  return { execute, isExecuting };
}
