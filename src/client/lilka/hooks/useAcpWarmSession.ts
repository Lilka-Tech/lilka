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
  /** Automatically warms ACP options on mount (defaults to true). Set false to require explicit manual loading. */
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

function buildScopeIdentity(projectId: string | null | undefined, conversationId: string | null | undefined, agentId: string | null | undefined): string {
  return `${projectId || 'global'}:${conversationId}:${agentId}`;
}

export function useAcpWarmSession({
  projectId,
  conversationId,
  agentId,
  workspaceCwd,
  enabled = true,
  warmOnMount = true,
}: UseAcpWarmSessionOptions): UseAcpWarmSessionReturn {
  const [providerName, setProviderName] = useState<string | null>(null);
  const [warmSessionId, setWarmSessionId] = useState<string | null>(null);
  const [status, setStatus] = useState<AcpWarmSessionStatus>(() => (enabled && warmOnMount && conversationId && agentId ? 'warming' : 'idle'));
  const [discovery, setDiscovery] = useState<AcpDiscoveryResultResponse | null>(null);
  const statusRef = useRef<AcpWarmSessionStatus>(status);
  const warmSessionIdRef = useRef<string | null>(null);
  const synchronizationRef = useRef(0);
  const scopeKeyRef = useRef<string | null>(null);
  /** Last observed chat scope (project+conversation+agent), used to revoke manual
   * discovery authority whenever the user leaves that scope. */
  const observedScopeRef = useRef<string | null>(null);
  /** Identity of the last warmed chat scope (project+conversation+agent) WITHOUT the
   * refresh token. A change here is a real scope switch (clear options); a change
   * only in `refreshToken` is an explicit reconnect of the SAME scope. */
  const scopeIdentityRef = useRef<string | null>(null);
  const releasesRef = useRef<WarmSessionReleases>({ owner: null, deferred: new Map() });
  const workspaceCwdRef = useRef(workspaceCwd);
  const [refreshToken, setRefreshToken] = useState(0);
  const manualScopeRef = useRef<string | null>(null);

  workspaceCwdRef.current = workspaceCwd;
  statusRef.current = status;

  const refresh = useCallback(() => {
    if (!enabled || !conversationId || !agentId) return;
    manualScopeRef.current = buildScopeIdentity(projectId, conversationId, agentId);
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
    const scopeIdentity = buildScopeIdentity(projectId, conversationId, agentId);
    const observedScopeChanged = observedScopeRef.current !== scopeIdentity;
    // A manual request authorizes only this chat/agent/project. Leaving that
    // scope consumes the authorization; returning does not restart a process.
    if (observedScopeChanged && manualScopeRef.current !== scopeIdentity) manualScopeRef.current = null;
    observedScopeRef.current = scopeIdentity;
    if (!enabled || !conversationId || !agentId || (!warmOnMount && manualScopeRef.current !== scopeIdentity)) {
      if (!enabled || !conversationId || !agentId) manualScopeRef.current = null;
      scopeIdentityRef.current = null;
      warmSessionIdRef.current = null;
      statusRef.current = 'idle';
      setStatus('idle');
      setProviderName(null);
      setDiscovery(null);
      setWarmSessionId(null);
      return;
    }

    const isScopeSwitch = scopeIdentityRef.current !== scopeIdentity;
    scopeIdentityRef.current = scopeIdentity;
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

      // Reset the surface on a real scope switch or when transitioning from idle/error
      // (e.g. clicking "Load options" or retrying after a failure). On a same-scope
      // reconnect from ready/busy, keep the last known discovery/status visible until
      // the fresh result arrives so the options never blink out.
      if (isScopeSwitch || statusRef.current === 'idle' || statusRef.current === 'error') {
        statusRef.current = 'warming';
        setStatus('warming');
        setProviderName(null);
        setDiscovery(null);
      }

      try {
        const result = await trpcClient.acpRouter.ensureWarmSession.mutate({
          projectId: projectId || null,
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
        const nextStatus: AcpWarmSessionStatus =
          result.status === 'error' || !result.ok ? 'error' : result.status === 'ready' ? 'ready' : result.status === 'busy' ? 'busy' : 'warming';
        statusRef.current = nextStatus;
        setStatus(nextStatus);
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
            statusRef.current = 'unsupported';
            setStatus('unsupported');
            setDiscovery(null);
            return;
          }
          statusRef.current = 'error';
          setStatus('error');
          setDiscovery({
            ok: false,
            error: error instanceof Error && error.message ? error.message : uiText('hooks.failed.to.warm.up.acp.session.aa7a2b'),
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
          const nextStatus: AcpWarmSessionStatus = !snapshot.ok ? 'error' : snapshot.status;
          statusRef.current = nextStatus;
          setStatus(nextStatus);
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
