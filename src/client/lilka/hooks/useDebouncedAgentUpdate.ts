import { useCallback, useEffect, useRef, useState } from 'react';
import { trpc } from '@/client/lilka/service';
import type { UpdateAgentInput } from '@/server/lilka/agents/domain/dtos/agent.dto';

type AgentPatch = Omit<UpdateAgentInput, 'id'>;
type AgentField = keyof AgentPatch;

export type AgentSaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

export interface UseDebouncedAgentUpdateResult {
  updateField: <K extends AgentField>(field: K, value: AgentPatch[K]) => void;
  flush: () => void;
  status: AgentSaveStatus;
  error: string | null;
  lastSavedAt: number | null;
}

/**
 * Coalesces partial agent updates and sends them via `agentRouter.updateAgent`
 * after a quiet period. Multiple fields set within the debounce window are
 * merged into a single request. Status is exposed for footer indicators
 * ("salvo", "salvando…", "erro").
 */
export function useDebouncedAgentUpdate(agentId: string, delay = 800): UseDebouncedAgentUpdateResult {
  const updateAgentMutation = trpc.agentRouter.updateAgent.useMutation();
  const utils = trpc.useUtils();

  const pendingRef = useRef<AgentPatch>({});
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [status, setStatus] = useState<AgentSaveStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);

  const flushNow = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const patch = pendingRef.current;
    const keys = Object.keys(patch) as AgentField[];
    if (keys.length === 0) return;
    pendingRef.current = {};
    setStatus('saving');
    setError(null);
    updateAgentMutation.mutate(
      { id: agentId, ...patch },
      {
        onSuccess: () => {
          setStatus('saved');
          setLastSavedAt(Date.now());
          void utils.agentRouter.queryAgentById.invalidate({ id: agentId });
          void utils.agentRouter.queryAgents.invalidate();
        },
        onError: (err) => {
          setStatus('error');
          setError(err.message || 'Falha ao salvar agente');
        },
      },
    );
  }, [agentId, updateAgentMutation, utils]);

  const updateField = useCallback(
    <K extends AgentField>(field: K, value: AgentPatch[K]) => {
      pendingRef.current = { ...pendingRef.current, [field]: value };
      setStatus('dirty');
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(flushNow, delay);
    },
    [delay, flushNow],
  );

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        flushNow();
      }
    };
  }, [flushNow]);

  return { updateField, flush: flushNow, status, error, lastSavedAt };
}
