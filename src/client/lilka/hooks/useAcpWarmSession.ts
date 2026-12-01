import { useCallback, useEffect, useRef, useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { trpcClient } from '@/client/lilka/service';
import type { AcpDiscoveryResultResponse } from '@/server/lilka/acps/inbound/dtos/acp-provider.dto';

export type AcpWarmSessionStatus = 'idle' | 'warming' | 'ready' | 'busy' | 'error' | 'unsupported';

export interface UseAcpWarmSessionOptions {
  projectId: string | null | undefined;
  conversationId: string | null | undefined;
  agentId: string | null | undefined;
  workspaceCwd?: string;
  enabled?: boolean;
  /** Explicit opt-in only. The default opens ACP on send. */
  warmOnMount?: boolean;
}

export interface UseAcpWarmSessionReturn {
  providerName: string | null;
  warmSessionId: string | null;
  status: AcpWarmSessionStatus;
  discovery: AcpDiscoveryResultResponse | null;
  refresh: () => void;
  synchronize: () => void;
  /** Replaces the current discovery in place (e.g. after a live config-option change) without re-warming. */
  patchDiscovery: (discovery: AcpDiscoveryResultResponse) => void;
}

/** A missing optional RPC procedure says nothing about the provider session itself. */
export function isWarmSessionProcedureUnsupported(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as { message?: unknown; data?: { code?: unknown } };
  return (
    (record.data?.code === 'NOT_FOUND' || record.data?.code === 'METHOD_NOT_SUPPORTED') &&
    typeof record.message === 'string' &&
    record.message.includes('acpRouter.ensureWarmSession') &&
    /procedure/i.test(record.message) &&
    /no |not found/i.test(record.message)
  );
}

const HEARTBEAT_MS = 30_000;
const RELEASE_DELAY_MS = 250;

type WarmSessionReleases = {
  owner: { identity: string; pending: boolean; sessionId: string | null } | null;
  deferred: Map<string, string>;
};

function releaseUnusedSession(releases: WarmSessionReleases, sessionId: string, scopeIdentity: string) {
  const active = releases.owner;
  if (active?.sessionId === sessionId) {
    releases.deferred.delete(sessionId);
    return;
  }
  // The backend may have reused this session before its response reaches us.
  if (active?.identity === scopeIdentity && active.pending) {
    releases.deferred.set(sessionId, scopeIdentity);
    return;
  }
  releases.deferred.delete(sessionId);
  void trpcClient.acpRouter.releaseWarmSession.mutate({ warmSessionId: sessionId }).catch(() => {});
}

function releaseDeferredSessions(releases: WarmSessionReleases) {
  for (const [sessionId, identity] of releases.deferred) releaseUnusedSession(releases, sessionId, identity);
}

export function useAcpWarmSession({
  projectId,
  conversationId,
  agentId,
  workspaceCwd,
  enabled = true,
  warmOnMount = false,
}: UseAcpWarmSessionOptions): UseAcpWarmSessionReturn {
  const [providerName, setProviderName] = useState<string | null>(null);
  const [warmSessionId, setWarmSessionId] = useState<string | null>(null);
  const [status, setStatus] = useState<AcpWarmSessionStatus>('idle');
  const [discovery, setDiscovery] = useState<AcpDiscoveryResultResponse | null>(null);
  const warmSessionIdRef = useRef<string | null>(null);
  const synchronizationRef = useRef(0);
  const scopeKeyRef = useRef<string | null>(null);
  /** Identity of the current chat scope (project+conversation+agent) WITHOUT the
   * refresh token. A change here is a real scope switch (clear options); a change
   * only in `refreshToken` is an explicit reconnect of the SAME scope. */
  const scopeIdentityRef = useRef<string | null>(null);
  const releasesRef = useRef<WarmSessionReleases>({ owner: null, deferred: new Map() });
  const workspaceCwdRef = useRef(workspaceCwd);
  const [refreshToken, setRefreshToken] = useState(0);
  const manualScopeRef = useRef<string | null>(null);

  workspaceCwdRef.current = workspaceCwd;

  const refresh = useCallback(() => {
    if (!enabled || !projectId || !conversationId || !agentId) return;
    manualScopeRef.current = `${projectId}:${conversationId}:${agentId}`;
    const currentId = warmSessionIdRef.current;
    if (currentId) {
      warmSessionIdRef.current = null;
      setWarmSessionId(null);
      void trpcClient.acpRouter.releaseWarmSession.mutate({ warmSessionId: currentId }).catch(() => {});
    }
    setRefreshToken((value) => value + 1);
  }, [enabled, projectId, conversationId, agentId]);

  const patchDiscovery = useCallback((next: AcpDiscoveryResultResponse) => {
    synchronizationRef.current += 1;
    setDiscovery(next);
  }, []);

  useEffect(() => {
    warmSessionIdRef.current = warmSessionId;
  }, [warmSessionId]);

  useEffect(() => {
    const scopeIdentity = `${projectId}:${conversationId}:${agentId}`;
    const isScopeSwitch = scopeIdentityRef.current !== scopeIdentity;
    // A manual request authorizes only this chat/agent/project. Leaving that
    // scope consumes the authorization; returning does not restart a process.
    if (isScopeSwitch && manualScopeRef.current !== scopeIdentity) manualScopeRef.current = null;
    scopeIdentityRef.current = scopeIdentity;
    if (!enabled || !projectId || !conversationId || !agentId || (!warmOnMount && manualScopeRef.current !== scopeIdentity)) {
      if (!enabled || !projectId || !conversationId || !agentId) manualScopeRef.current = null;
      warmSessionIdRef.current = null;
      setStatus('idle');
      setProviderName(null);
      setDiscovery(null);
      setWarmSessionId(null);
      return;
    }

    const scopeKey = `${scopeIdentity}:${refreshToken}`;
    // A true scope switch (different chat/agent) must clear stale options; a
    // same-scope reconnect (only refreshToken changed) or a benign re-render
    // must NOT — otherwise the options bar tears down and rebuilds, which the
    // user sees as "flickering" (load → unload → load) during generation.
    scopeKeyRef.current = scopeKey;
    const owner = { identity: scopeIdentity, pending: true, sessionId: null as string | null };
    releasesRef.current.owner = owner;
    let disposed = false;

    void (async () => {
      if (disposed || scopeKeyRef.current !== scopeKey) return;

      // Only reset the surface on a real scope switch. On a same-scope reconnect,
      // keep the last known discovery/status visible until the fresh result
      // arrives so the options never blink out.
      if (isScopeSwitch) {
        setStatus('warming');
        setProviderName(null);
        setDiscovery(null);
      }

      try {
        const result = await trpcClient.acpRouter.ensureWarmSession.mutate({
          projectId,
          conversationId,
          agentId,
          workspaceCwd: workspaceCwdRef.current,
        });
        if (disposed || scopeKeyRef.current !== scopeKey) {
          releaseUnusedSession(releasesRef.current, result.warmSessionId, scopeIdentity);
          return;
        }

        owner.pending = false;
        owner.sessionId = result.warmSessionId;
        releaseDeferredSessions(releasesRef.current);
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
      } catch (error) {
        if (!disposed) {
          owner.pending = false;
          releaseDeferredSessions(releasesRef.current);
          if (isWarmSessionProcedureUnsupported(error)) {
            warmSessionIdRef.current = null;
            setWarmSessionId(null);
            setProviderName(null);
            setStatus('unsupported');
            setDiscovery(null);
            return;
          }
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
      if (releasesRef.current.owner === owner) releasesRef.current.owner = null;
      // Deferred releases must also finish if the pending request is abandoned.
      setTimeout(() => releaseDeferredSessions(releasesRef.current), RELEASE_DELAY_MS);
      const currentId = warmSessionIdRef.current;
      if (currentId) {
        warmSessionIdRef.current = null;
        setWarmSessionId(null);
        setTimeout(() => releaseUnusedSession(releasesRef.current, currentId, scopeIdentity), RELEASE_DELAY_MS);
      }
      // Intentionally do NOT clear status/providerName/discovery here. The next
      // effect run either re-warms the SAME scope (and should keep the options
      // visible), switches scope (cleared at the top of the effect), or disables
      // the hook (cleared in the disabled branch). Clearing on every cleanup made
      // the options bar blink out on any benign dependency change.
    };
  }, [enabled, warmOnMount, projectId, conversationId, agentId, refreshToken]);

  const synchronize = useCallback(() => {
    const sessionId = warmSessionIdRef.current;
    if (!sessionId) return;
    const sequence = ++synchronizationRef.current;
    void trpcClient.acpRouter.heartbeatWarmSession
      .mutate({ warmSessionId: sessionId })
      .then((result) => {
        if (warmSessionIdRef.current !== sessionId || sequence !== synchronizationRef.current) return;
        if (!result.ok) {
          refresh();
          return;
        }
        if (result.snapshot) {
          const snapshot = result.snapshot;
          setStatus(!snapshot.ok ? 'error' : snapshot.status);
          setProviderName(snapshot.providerName ?? null);
          setDiscovery({
            ok: snapshot.ok,
            error: snapshot.error ?? null,
            agentCapabilities: null,
            configOptions: snapshot.configOptions,
            modes: snapshot.modes,
            availableCommands: snapshot.availableCommands,
          });
        }
      })
      .catch(() => {});
  }, [refresh]);

  useEffect(() => {
    if (!warmSessionId || (status !== 'ready' && status !== 'busy')) return;

    const intervalId = window.setInterval(
      () => {
        synchronize();
      },
      status === 'busy' ? 1_000 : HEARTBEAT_MS,
    );

    return () => window.clearInterval(intervalId);
  }, [warmSessionId, status, synchronize]);

  return {
    warmSessionId,
    status,
    discovery,
    refresh,
    synchronize,
    patchDiscovery,
    providerName,
  };
}
