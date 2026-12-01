export class RemotePlatformError extends Error {
  constructor(
    readonly status: number,
    readonly malformed = false,
  ) {
    super(status === 0 || status >= 500 ? 'Remote platform unavailable' : 'Remote platform request denied');
  }
  get transient() {
    return !this.malformed && (this.status === 0 || this.status === 429 || this.status >= 500);
  }
}

export function platformRpcError(error: any, status: number) {
  const data = error?.json?.data ?? error?.data;
  const denied: Record<string, number> = { UNAUTHORIZED: 401, FORBIDDEN: 403, NOT_FOUND: 404, BAD_REQUEST: 400, CONFLICT: 409 };
  if (data && typeof data.code === 'string' && Object.hasOwn(denied, data.code)) return new RemotePlatformError(denied[data.code]);
  if (['INTERNAL_SERVER_ERROR', 'TIMEOUT', 'TOO_MANY_REQUESTS'].includes(data?.code)) return new RemotePlatformError(status);
  return new RemotePlatformError(status, true);
}

export function remotePlatformOrigin() {
  const url = new URL(process.env.LILKA_PLATFORM_API_URL?.trim() || 'http://127.0.0.1:3001');
  if (
    url.username ||
    url.password ||
    !['http:', 'https:'].includes(url.protocol) ||
    (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  )
    throw new Error('Invalid platform origin');
  return url.origin;
}
