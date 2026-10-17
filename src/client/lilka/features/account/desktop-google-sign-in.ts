import { resolveApiRestOrigin } from '@/client/lilka/config';
import { apiTrpcClient } from '@/client/lilka/service';
import type { ApiSessionUser } from './api-auth-session';

export type DesktopSignInSession = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  refreshExpiresIn: number;
  user: ApiSessionUser;
};
export class DesktopSignInError extends Error {
  constructor(readonly reason: 'expired' | 'failed' | 'unavailable') {
    super(`Desktop sign-in ${reason}`);
  }
}
function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}
export async function createDesktopPkce(): Promise<{
  verifier: string;
  challenge: string;
}> {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const verifier = base64url(bytes);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: base64url(new Uint8Array(digest)) };
}
function assertActive(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException('Sign-in cancelled', 'AbortError');
}
function wait(signal: AbortSignal, milliseconds: number) {
  return new Promise<void>((resolve, reject) => {
    assertActive(signal);
    const abort = () => {
      clearTimeout(timer);
      reject(new DOMException('Sign-in cancelled', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, milliseconds);
    signal.addEventListener('abort', abort, { once: true });
  });
}
export function desktopGoogleLoginUrl(requestId: string, origin = resolveApiRestOrigin()) {
  const url = new URL(origin);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
    throw new DesktopSignInError('unavailable');
  return `${url.origin}/v1/auth/desktop/login/${encodeURIComponent(requestId)}`;
}
type Dependencies = {
  start: (input: { codeChallenge: string }) => Promise<{ requestId: string; expiresAt: string }>;
  exchange: (input: { requestId: string; codeVerifier: string }) => Promise<{ ready: false } | { ready: true; session: DesktopSignInSession }>;
  open: (url: string) => Promise<void>;
  pause: (signal: AbortSignal, milliseconds: number) => Promise<void>;
  now: () => number;
};
const defaults: Dependencies = {
  start: (input) => apiTrpcClient.authRouter.startDesktopSignIn.mutate(input),
  exchange: (input) => apiTrpcClient.authRouter.exchangeDesktopSignIn.mutate(input),
  open: async (url) => {
    const open = window.electronAPI?.openExternal;
    if (!open || !(await open(url)).success) throw new DesktopSignInError('unavailable');
  },
  pause: wait,
  now: Date.now,
};
/** Verifier and returned credentials live only in this operation; the browser URL contains an opaque request ID. */
export async function runDesktopGoogleSignIn(
  signal: AbortSignal,
  onPending: (url: string) => void,
  dependencies: Partial<Dependencies> = {},
): Promise<DesktopSignInSession> {
  const deps = { ...defaults, ...dependencies };
  assertActive(signal);
  const pkce = await createDesktopPkce();
  assertActive(signal);
  const request = await deps.start({ codeChallenge: pkce.challenge });
  assertActive(signal);
  const expires = Date.parse(request.expiresAt);
  if (!Number.isFinite(expires) || expires <= deps.now()) throw new DesktopSignInError('expired');
  const deadline = Math.min(expires, deps.now() + 5 * 60_000);
  const url = desktopGoogleLoginUrl(request.requestId);
  onPending(url);
  await deps.open(url);
  while (deps.now() < deadline) {
    assertActive(signal);
    const result = await deps.exchange({
      requestId: request.requestId,
      codeVerifier: pkce.verifier,
    });
    assertActive(signal);
    if (result.ready) return result.session;
    await deps.pause(signal, Math.min(1_500, deadline - deps.now()));
  }
  throw new DesktopSignInError('expired');
}
