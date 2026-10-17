import { trpcClient } from '@/client/lilka/service';

const REVISION_KEY = 'lilka:remote-session-client-revision';
let lastRevision = 0;
/** Ordering only, never authorization. Persist across reload; tolerate clock rollback. */
export function nextRemoteSessionRevision(): number {
  let persisted = 0;
  try {
    persisted = Number(localStorage.getItem(REVISION_KEY)) || 0;
  } catch {
    /* memory fallback */
  }
  lastRevision = Math.max(lastRevision + 1, Number.isSafeInteger(persisted) ? persisted + 1 : 0, Date.now() * 1_000);
  try {
    localStorage.setItem(REVISION_KEY, String(lastRevision));
  } catch {
    /* memory fallback */
  }
  return lastRevision;
}
/** Credentials use this browser-only transport; no tool/model argument contains them. */
export function syncDesktopRemoteSession(accessToken: string | null, tenantId: string | null) {
  return trpcClient.remoteSessionRouter.syncSession.mutate({ accessToken, tenantId, clientRevision: nextRemoteSessionRevision() });
}
export function readActiveRemoteTenant(): string | null {
  try {
    return localStorage.getItem('lilka:active-tenant-id') || null;
  } catch {
    return null;
  }
}
