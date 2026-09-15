import { useCallback, useEffect, useRef, useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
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
  providerName: string | null;
  warmSessionId: string | null;
  status: AcpWarmSessionStatus;
  discovery: AcpDiscoveryResultResponse | null;
  refresh: () => void;
  /** Replaces the current discovery in place (e.g. after a live config-option change) without re-warming. */
  patchDiscovery: (discovery: AcpDiscoveryResultResponse) => void;
}

const HEARTBEAT_MS = 30_000;
const RELEASE_DELAY_MS = 250;

export function useAcpWarmSession({ projectId, conversationId, agentId, workspaceCwd, enabled = true }: UseAcpWarmSessionOptions): UseAcpWarmSessionReturn {
  const [providerName, setProviderName] = useState<string | null>(null);
  const [warmSessionId, setWarmSessionId] = useState<string | null>(null);
  const [status, setStatus] = useState<AcpWarmSessionStatus>('idle');
  const [discovery, setDiscovery] = useState<AcpDiscoveryResultResponse | null>(null);
  const warmSessionIdRef = useRef<string | null>(null);
  const scopeKeyRef = useRef<string | null>(null);
  const releaseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const workspaceCwdRef = useRef(workspaceCwd);
  const [refreshToken, setRefreshToken] = useState(0);

  workspaceCwdRef.current = workspaceCwd;

  const refresh = useCallback(() => {
    const currentId = warmSessionIdRef.current;
    if (currentId) {
      warmSessionIdRef.current = null;
      setWarmSessionId(null);
      void trpcClient.acpRouter.releaseWarmSession.mutate({ warmSessionId: currentId }).catch(() => {});
    }
    setRefreshToken((value) => value + 1);
  }, []);

  const patchDiscovery = useCallback((next: AcpDiscoveryResultResponse) => {
    setDiscovery(next);
  }, []);

  useEffect(() => {
    warmSessionIdRef.current = warmSessionId;
  }, [warmSessionId]);

  useEffect(() => {
    if (!enabled || !projectId || !conversationId || !agentId) {
      warmSessionIdRef.current = null;
      setStatus('idle');
      setProviderName(null);
      setDiscovery(null);
      setWarmSessionId(null);
      return;
    }

    const scopeKey = `${projectId}:${conversationId}:${agentId}:${refreshToken}`;
    scopeKeyRef.current = scopeKey;
    let disposed = false;

    if (releaseTimerRef.current) {
      clearTimeout(releaseTimerRef.current);
      releaseTimerRef.current = null;
    }

    void (async () => {
      if (disposed || scopeKeyRef.current !== scopeKey) return;

      setStatus('warming');
      setProviderName(null);
      setDiscovery(null);

      try {
        const result = await trpcClient.acpRouter.ensureWarmSession.mutate({
          projectId,
          conversationId,
          agentId,
          workspaceCwd: workspaceCwdRef.current,
        });
        if (disposed || scopeKeyRef.current !== scopeKey) {
          await trpcClient.acpRouter.releaseWarmSession.mutate({ warmSessionId: result.warmSessionId }).catch(() => {});
          return;
        }

        warmSessionIdRef.current = result.warmSessionId;
        setWarmSessionId(result.warmSessionId);
        setProviderName(result.providerName ?? null);
        setStatus(result.status === 'error' || !result.ok ? 'error' : result.status === 'ready' ? 'ready' : result.status === 'busy' ? 'busy' : 'warming');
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
          setDiscovery({
            ok: false,
            error: uiText('hooks.failed.to.warm.up.acp.session.aa7a2b'),
            configOptions: [],
            modes: null,
            availableCommands: [],
            agentCapabilities: null,
          });
        }
      }
    })();

    return () => {
      disposed = true;
      const currentId = warmSessionIdRef.current;
      if (currentId) {
        warmSessionIdRef.current = null;
        setWarmSessionId(null);
        if (releaseTimerRef.current) clearTimeout(releaseTimerRef.current);
        releaseTimerRef.current = setTimeout(() => {
          releaseTimerRef.current = null;
          void trpcClient.acpRouter.releaseWarmSession.mutate({ warmSessionId: currentId }).catch(() => {});
        }, RELEASE_DELAY_MS);
      }
      setStatus('idle');
      setProviderName(null);
      setDiscovery(null);
    };
  }, [enabled, projectId, conversationId, agentId, refreshToken]);

  useEffect(() => {
    if (!warmSessionId || (status !== 'ready' && status !== 'busy')) return;

    const intervalId = window.setInterval(() => {
      void trpcClient.acpRouter.heartbeatWarmSession
        .mutate({ warmSessionId })
        .then((result) => {
          if (!result.ok && warmSessionIdRef.current === warmSessionId) refresh();
        })
        .catch(() => {});
    }, HEARTBEAT_MS);

    return () => window.clearInterval(intervalId);
  }, [warmSessionId, status, refresh]);

  return { warmSessionId, status, discovery, refresh, patchDiscovery, providerName };
}
