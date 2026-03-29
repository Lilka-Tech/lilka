import { useCallback } from 'react';
import { useStreamExecution } from './useStreamExecution';

export interface UseCommandExecutionOptions {
  commandId: string;
  onChunk?: (chunk: string) => void;
  onError?: (error: Error) => void;
}

export function useCommandExecution(options: UseCommandExecutionOptions) {
  const { commandId, onChunk, onError } = options;
  const buildInput = useCallback((input: string) => ({ commandId, input }), [commandId]);

  return useStreamExecution({
    procedure: 'commandRouter.executeCommand',
    buildInput,
    onChunk,
    onError,
  });
}
