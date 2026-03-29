import { useCallback } from 'react';
import { useStreamExecution } from './useStreamExecution';

interface UseExecutionOptions {
  procedure: string;
  entityKey: string;
  entityId: string;
  onChunk?: (chunk: string) => void;
  onError?: (error: Error) => void;
}

export function useExecution(options: UseExecutionOptions) {
  const { procedure, entityKey, entityId, onChunk, onError } = options;
  const buildInput = useCallback(
    (input: string) => ({ [entityKey]: entityId, input }),
    [entityKey, entityId],
  );
  return useStreamExecution({ procedure, buildInput, onChunk, onError });
}

export function useAgencyExecution(opts: {
  agencyId: string;
  onChunk?: (chunk: string) => void;
  onError?: (error: Error) => void;
}) {
  return useExecution({
    procedure: 'agencyRouter.executeAgency',
    entityKey: 'agencyId',
    entityId: opts.agencyId,
    onChunk: opts.onChunk,
    onError: opts.onError,
  });
}

export function useCommandExecution(opts: {
  commandId: string;
  onChunk?: (chunk: string) => void;
  onError?: (error: Error) => void;
}) {
  return useExecution({
    procedure: 'commandRouter.executeCommand',
    entityKey: 'commandId',
    entityId: opts.commandId,
    onChunk: opts.onChunk,
    onError: opts.onError,
  });
}
