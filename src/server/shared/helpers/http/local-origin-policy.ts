/**
 * Origin/Host policy for the desktop server. It only listens on loopback, but a
 * malicious page can still target 127.0.0.1 (or use DNS rebinding), so browser
 * requests must come from the app itself (file:// -> "null") or a local dev
 * origin.
 */
export function isAllowedLocalOrigin(origin: string | undefined): boolean {
  if (!origin || origin === 'null') return true;
  try {
    const url = new URL(origin);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    return url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]' || url.hostname === '::1';
  } catch {
    return false;
  }
}

/** Reject DNS-rebinding requests whose Host header is not loopback. */
export function isAllowedLocalHost(host: string | undefined): boolean {
  if (!host) return false;
  const hostname = host.replace(/:\d+$/, '').toLowerCase();
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname === '::1';
}
