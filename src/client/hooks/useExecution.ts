import { useCallback } from 'react';
import { useStreamExecution } from './useStreamExecution';

interface UseExecutionOptions {
  agentId: string;
  onChunk?: (chunk: string) => void;
  onError?: (error: Error) => void;
  agencyId?: string;
  commandId?: string;
}

export function useExecution(options: UseExecutionOptions) {
  const { agentId, onChunk, onError, agencyId, commandId } = options;
  const buildInput = useCallback(
    (input: string) => ({
      agentId,
      conversationId: crypto.randomUUID(),
      userPrompt: input,
      ...(agencyId && { agencyId }),
      ...(commandId && { commandId }),
    }),
    [agentId, agencyId, commandId],
  );
  return useStreamExecution({ procedure: 'messageRouter.stream', buildInput, onChunk, onError });
}

export function useAgencyExecution(opts: {
  agencyId: string;
  agentId: string;
  onChunk?: (chunk: string) => void;
  onError?: (error: Error) => void;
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
  onChunk?: (chunk: string) => void;
  onError?: (error: Error) => void;
}) {
  return useExecution({
    agentId: opts.agentId,
    commandId: opts.commandId,
    onChunk: opts.onChunk,
    onError: opts.onError,
  });
}
