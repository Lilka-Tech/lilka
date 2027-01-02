import { StreamIdleTimeoutError } from './stream-idle-timeout';

export const MAX_TRANSIENT_SAME_MODEL_RETRIES = 3;

const TRANSIENT_ERROR_CODES = new Set([
  'ECONNRESET',
  'ETIMEDOUT',
  'EPIPE',
  'ECONNREFUSED',
  'EADDRNOTAVAIL',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'EAI_AGAIN',
  'UND_ERR_SOCKET',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_CLOSED',
  'HPE_INVALID_EOF_STATE',
  'ERR_HTTP_INVALID_STATUS_CODE',
]);

const TRANSIENT_HTTP_STATUSES = new Set([429, 502, 503, 504]);

const TRANSIENT_MESSAGE_PATTERNS: readonly RegExp[] = [
  /\b(?:ECONNRESET|ETIMEDOUT|EPIPE|EADDRNOTAVAIL|ENETUNREACH|EHOSTUNREACH|UND_ERR_SOCKET|HPE_INVALID_EOF_STATE)\b/i,
  /fetch failed|other side closed|socket hang up|socket connection was closed unexpectedly|connection reset by peer|address not available|invalid eof state|does not match the http\/1\.1 protocol|premature close/i,
  /(?:^|\s|status(?:\s*code)?\s*[:=]?\s*|http\s+)(?:429|502|503|504)(?:\b|\s|$)/i,
];

function asErrorRecord(error: unknown): Record<string, unknown> | null {
  return error && typeof error === 'object' ? (error as Record<string, unknown>) : null;
}

function getNestedErrorItems(node: unknown): unknown[] {
  const record = asErrorRecord(node);
  if (!record) return [];
  const children: unknown[] = [];
  if (record.cause !== undefined) children.push(record.cause);
  if (record.lastError !== undefined) children.push(record.lastError);
  if (Array.isArray(record.errors)) children.push(...record.errors);
  return children;
}

function visitErrorNode(node: unknown, depth: number, maxDepth: number, visited: Set<unknown>, chain: unknown[]): void {
  if (node == null || visited.has(node)) return;
  visited.add(node);
  chain.push(node);
  if (depth >= maxDepth) return;
  for (const child of getNestedErrorItems(node)) {
    visitErrorNode(child, depth + 1, maxDepth, visited, chain);
  }
}

function collectErrorChain(error: unknown, maxDepth = 6): unknown[] {
  const chain: unknown[] = [];
  visitErrorNode(error, 0, maxDepth, new Set<unknown>(), chain);
  return chain;
}

function isAbortNode(node: unknown): boolean {
  if (node instanceof DOMException && node.name === 'AbortError') return true;
  const record = asErrorRecord(node);
  return Boolean(record && (record.name === 'AbortError' || record.code === 'ABORT_ERR'));
}

export function isUserAbortError(error: unknown): boolean {
  return collectErrorChain(error).some(isAbortNode);
}

function readHttpStatus(record: Record<string, unknown>): number | null {
  const candidates = [record.statusCode, record.status, asErrorRecord(record.response)?.status];
  const match = candidates.find((candidate): candidate is number => typeof candidate === 'number' && Number.isInteger(candidate));
  return match ?? null;
}

function matchesTransientMessage(message: string): boolean {
  return TRANSIENT_MESSAGE_PATTERNS.some((pattern) => pattern.test(message));
}

function hasTransientCode(record: Record<string, unknown>): boolean {
  return typeof record.code === 'string' && TRANSIENT_ERROR_CODES.has(record.code.toUpperCase());
}

function hasTransientStatus(record: Record<string, unknown>): boolean {
  const status = readHttpStatus(record);
  return status !== null && TRANSIENT_HTTP_STATUSES.has(status);
}

function hasTransientMessage(record: Record<string, unknown>): boolean {
  return typeof record.message === 'string' && matchesTransientMessage(record.message);
}

function isTransientRecord(record: Record<string, unknown>): boolean {
  return hasTransientCode(record) || hasTransientStatus(record) || hasTransientMessage(record);
}

function isTransientNode(node: unknown): boolean {
  if (node instanceof StreamIdleTimeoutError) return true;
  if (typeof node === 'string') return matchesTransientMessage(node);
  const record = asErrorRecord(node);
  return Boolean(record && isTransientRecord(record));
}

/**
 * Returns `true` for transient mid-stream transport/network failures that are safe to
 * retry against the same model, while strictly returning `false` for user aborts.
 */
export function isTransientStreamTransportError(error: unknown): boolean {
  const chain = collectErrorChain(error);
  if (chain.some(isAbortNode)) return false;
  return chain.some(isTransientNode);
}

/**
 * Computes bounded exponential backoff delay in milliseconds (e.g. 500ms, 1500ms, 4500ms, capped at 5000ms).
 */
export function computeTransientRetryDelayMs(retryIndex: number, baseMs = 500): number {
  const safeBase = Math.max(0, Math.trunc(baseMs));
  const safeIndex = Math.max(0, Math.trunc(retryIndex));
  const maxMs = Math.max(safeBase * 10, 5_000);
  return Math.min(maxMs, Math.round(safeBase * 3 ** safeIndex));
}

/**
 * Waits `ms` milliseconds unless `signal` aborts first.
 * Resolves `true` if the wait completed, or `false` immediately when aborted.
 */
export function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  if (ms <= 0) return Promise.resolve(true);

  return new Promise<boolean>((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
