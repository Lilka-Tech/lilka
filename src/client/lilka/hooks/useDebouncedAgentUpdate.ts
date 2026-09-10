import { useCallback, useEffect, useRef, useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { UpdateAgentInput } from '@/server/lilka/agents/inbound/dtos/agent.dto';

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

export interface AgentSaveController {
  flush: () => void;
  status: AgentSaveStatus;
  error: string | null;
  lastSavedAt: number | null;
}

interface AgentSaveRegistration {
  flush: () => void;
  status: AgentSaveStatus;
  error: string | null;
  lastSavedAt: number | null;
}

const saveRegistrations = new Map<string, Map<symbol, AgentSaveRegistration>>();
const saveListeners = new Map<string, Set<() => void>>();

function readAggregate(agentId: string): Omit<AgentSaveController, 'flush'> {
  const registrations = [...(saveRegistrations.get(agentId)?.values() ?? [])];
  const statuses = registrations.map((r) => r.status);

  let status: AgentSaveStatus = 'idle';
  if (statuses.includes('error')) status = 'error';
  else if (statuses.includes('saving')) status = 'saving';
  else if (statuses.includes('dirty')) status = 'dirty';
  else if (statuses.includes('saved')) status = 'saved';

  return {
    status,
    error: registrations.find((r) => r.error)?.error ?? null,
    lastSavedAt: registrations.reduce<number | null>((latest, r) => {
      if (!r.lastSavedAt) return latest;
      return latest === null || r.lastSavedAt > latest ? r.lastSavedAt : latest;
    }, null),
  };
}

function notifyAgentSaveListeners(agentId: string) {
  for (const listener of saveListeners.get(agentId) ?? []) listener();
}

function isSameSnapshot(a: Omit<AgentSaveController, 'flush'>, b: Omit<AgentSaveController, 'flush'>) {
  return a.status === b.status && a.error === b.error && a.lastSavedAt === b.lastSavedAt;
}

export function useAgentSaveController(agentId: string): AgentSaveController {
  const [snapshot, setSnapshot] = useState(() => readAggregate(agentId));

  useEffect(() => {
    const listener = () => {
      setSnapshot((current) => {
        const next = readAggregate(agentId);
        return isSameSnapshot(current, next) ? current : next;
      });
    };
    const listeners = saveListeners.get(agentId) ?? new Set<() => void>();
    listeners.add(listener);
    saveListeners.set(agentId, listeners);
    listener();

    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) saveListeners.delete(agentId);
    };
  }, [agentId]);

  const flush = useCallback(() => {
    for (const registration of saveRegistrations.get(agentId)?.values() ?? []) {
      registration.flush();
    }
  }, [agentId]);

  return { flush, ...snapshot };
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
  const registrationIdRef = useRef<symbol>(Symbol('agent-save-registration'));
  const mutationRef = useRef(updateAgentMutation);
  const utilsRef = useRef(utils);

  const pendingRef = useRef<AgentPatch>({});
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [status, setStatus] = useState<AgentSaveStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);

  useEffect(() => {
    mutationRef.current = updateAgentMutation;
    utilsRef.current = utils;
  }, [updateAgentMutation, utils]);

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
    mutationRef.current.mutate(
      { id: agentId, ...patch },
      {
        onSuccess: () => {
          setStatus('saved');
          setLastSavedAt(Date.now());
          void utilsRef.current.agentRouter.queryAgentById.invalidate({ id: agentId });
          void utilsRef.current.agentRouter.queryAgents.invalidate();
          void utilsRef.current.agentRouter.queryAgentsByProject.invalidate();
        },
        onError: (err) => {
          pendingRef.current = { ...patch, ...pendingRef.current };
          setStatus('error');
          setError(err.message || uiText('hooks.failed.to.save.agent.28572f'));
        },
      },
    );
  }, [agentId]);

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

  useEffect(() => {
    const registrationId = registrationIdRef.current;
    const registrations = saveRegistrations.get(agentId) ?? new Map<symbol, AgentSaveRegistration>();
    registrations.set(registrationId, { flush: flushNow, status, error, lastSavedAt });
    saveRegistrations.set(agentId, registrations);
    notifyAgentSaveListeners(agentId);

    return () => {
      const currentRegistrations = saveRegistrations.get(agentId);
      currentRegistrations?.delete(registrationId);
      if (currentRegistrations?.size === 0) saveRegistrations.delete(agentId);
      notifyAgentSaveListeners(agentId);
    };
  }, [agentId, error, flushNow, lastSavedAt, status]);

  return { updateField, flush: flushNow, status, error, lastSavedAt };
}
