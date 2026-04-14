import { useCallback, useState } from 'react';
import type { StreamInput } from '@/server/lilka/messages/domain/types/stream-input.type';
import { type ErrorCallback, executeStream, type StreamCallback } from '../utils/stream';

interface UseStreamExecutionOptions {
  buildInput: (userInput: string) => StreamInput;
  onChunk?: StreamCallback;
  onError?: ErrorCallback;
}

export function useStreamExecution(options: UseStreamExecutionOptions) {
  const { buildInput, onChunk, onError } = options;
  const [isExecuting, setIsExecuting] = useState(false);

  const execute = useCallback(
    async (input: string) => {
      if (!input) return;
      setIsExecuting(true);
      try {
        await executeStream({
          input: buildInput(input),
          onChunk,
          onError,
        });
      } finally {
        setIsExecuting(false);
      }
    },
    [buildInput, onChunk, onError],
  );

  return { execute, isExecuting };
}
