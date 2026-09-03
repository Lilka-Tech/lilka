import { useCallback, useEffect, useRef, useState } from 'react';
import { trpcClient } from '@/client/lilka/service';
import type { AcpDiscoveryResultResponse } from '@/server/lilka/acps/inbound/dtos/acp-provider.dto';

export type AcpWarmSessionStatus = 'idle' | 'warming' | 'ready' | 'busy' | 'error';

export interface UseAcpWarmSessionOptions {
  projectId: string | null | undefined;
  conversationId: string | null | undefined;
  agentId: string | null | undefined;
  workspaceCwd?: string;
  enabled?: boolean;
}

export interface UseAcpWarmSessionReturn {
  warmSessionId: string | null;
  status: AcpWarmSessionStatus;
  discovery: AcpDiscoveryResultResponse | null;
  refresh: () => void;
}

const HEARTBEAT_MS = 30_000;

export function useAcpWarmSession({ projectId, conversationId, agentId, workspaceCwd, enabled = true }: UseAcpWarmSessionOptions): UseAcpWarmSessionReturn {
  const [warmSessionId, setWarmSessionId] = useState<string | null>(null);
  const [status, setStatus] = useState<AcpWarmSessionStatus>('idle');
  const [discovery, setDiscovery] = useState<AcpDiscoveryResultResponse | null>(null);
  const warmSessionIdRef = useRef<string | null>(null);
  const scopeKeyRef = useRef<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);

  const refresh = useCallback(() => {
    setRefreshToken((value) => value + 1);
  }, []);

  useEffect(() => {
    warmSessionIdRef.current = warmSessionId;
  }, [warmSessionId]);

  useEffect(() => {
    if (!enabled || !projectId || !conversationId || !agentId) {
      setStatus('idle');
      setDiscovery(null);
      setWarmSessionId(null);
      return;
    }

    const scopeKey = `${projectId}:${conversationId}:${agentId}:${workspaceCwd ?? ''}:${refreshToken}`;
    scopeKeyRef.current = scopeKey;
    let disposed = false;

    const releaseCurrent = async () => {
      const currentId = warmSessionIdRef.current;
      if (!currentId) return;
      warmSessionIdRef.current = null;
      setWarmSessionId(null);
      await trpcClient.acpRouter.releaseWarmSession.mutate({ warmSessionId: currentId }).catch(() => {});
    };

    void (async () => {
      await releaseCurrent();
      if (disposed || scopeKeyRef.current !== scopeKey) return;

      setStatus('warming');
      setDiscovery(null);

      try {
        const result = await trpcClient.acpRouter.ensureWarmSession.mutate({
          projectId,
          conversationId,
          agentId,
          workspaceCwd,
        });
        if (disposed || scopeKeyRef.current !== scopeKey) {
          await trpcClient.acpRouter.releaseWarmSession.mutate({ warmSessionId: result.warmSessionId }).catch(() => {});
          return;
        }

        warmSessionIdRef.current = result.warmSessionId;
        setWarmSessionId(result.warmSessionId);
        setStatus(result.status === 'ready' ? 'ready' : result.status === 'error' ? 'error' : 'warming');
        setDiscovery({
          ok: result.ok,
          error: result.error ?? null,
          agentCapabilities: null,
          configOptions: result.configOptions,
          modes: result.modes,
          availableCommands: result.availableCommands,
        });
      } catch {
        if (!disposed) {
          setStatus('error');
          setDiscovery({ ok: false, error: 'Falha ao aquecer sessão ACP', configOptions: [], modes: null, availableCommands: [], agentCapabilities: null });
        }
      }
    })();

    return () => {
      disposed = true;
      void releaseCurrent();
      setStatus('idle');
      setDiscovery(null);
    };
  }, [enabled, projectId, conversationId, agentId, workspaceCwd, refreshToken]);

  useEffect(() => {
    if (!warmSessionId || status !== 'ready') return;

    const intervalId = window.setInterval(() => {
      void trpcClient.acpRouter.heartbeatWarmSession.mutate({ warmSessionId }).catch(() => {});
    }, HEARTBEAT_MS);

    return () => window.clearInterval(intervalId);
  }, [warmSessionId, status]);

  return { warmSessionId, status, discovery, refresh };
}
