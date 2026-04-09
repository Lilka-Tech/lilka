import { useCallback, useState } from 'react';
import { config } from '../config';
import { type ErrorCallback, executeStream, type StreamCallback } from '../utils/stream';

const { trpcUrl: TRPC_URL } = config;

interface UseStreamExecutionOptions {
  procedure: string;
  buildInput: (userInput: string) => Record<string, unknown>;
  onChunk?: StreamCallback;
  onError?: ErrorCallback;
}

export function useStreamExecution(options: UseStreamExecutionOptions) {
  const { procedure, buildInput, onChunk, onError } = options;
  const [isExecuting, setIsExecuting] = useState(false);

  const execute = useCallback(
    async (input: string) => {
      if (!input) return;
      setIsExecuting(true);
      try {
        await executeStream({
          trpcUrl: TRPC_URL,
          procedure,
          input: buildInput(input),
          onChunk,
          onError,
        });
      } finally {
        setIsExecuting(false);
      }
    },
    [procedure, buildInput, onChunk, onError],
  );

  return { execute, isExecuting };
}
