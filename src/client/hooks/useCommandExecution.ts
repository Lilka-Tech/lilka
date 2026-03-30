import { useCallback } from 'react';
import { useStreamExecution } from './useStreamExecution';

export interface UseCommandExecutionOptions {
  commandId: string;
  agentId: string;
  onChunk?: (chunk: string) => void;
  onError?: (error: Error) => void;
}

export function useCommandExecution(options: UseCommandExecutionOptions) {
  const { commandId, agentId, onChunk, onError } = options;
  const buildInput = useCallback(
    (input: string) => ({
      agentId,
      conversationId: crypto.randomUUID(),
      userPrompt: input,
      commandId,
    }),
    [commandId, agentId],
  );

  return useStreamExecution({
    procedure: 'messageRouter.stream',
    buildInput,
    onChunk,
    onError,
  });
}
