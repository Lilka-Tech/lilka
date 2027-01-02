import { describe, expect, it } from 'bun:test';
import { StreamIdleTimeoutError } from '@/server/lilka/messages/domain/services/stream-idle-timeout';
import {
  computeTransientRetryDelayMs,
  isTransientStreamTransportError,
  isUserAbortError,
  sleepWithAbort,
} from '@/server/lilka/messages/domain/services/transient-stream-retry.helper';

describe('transient-stream-retry.helper', () => {
  it('identifies transient mid-stream transport and upstream status errors', () => {
    expect(isTransientStreamTransportError(new Error('read ECONNRESET'))).toBe(true);
    expect(isTransientStreamTransportError(Object.assign(new Error('connect failed'), { code: 'ETIMEDOUT' }))).toBe(true);
    expect(isTransientStreamTransportError(Object.assign(new Error('broken pipe'), { code: 'EPIPE' }))).toBe(true);
    expect(isTransientStreamTransportError(Object.assign(new Error('address not available'), { code: 'EADDRNOTAVAIL' }))).toBe(true);
    expect(isTransientStreamTransportError(Object.assign(new Error('network unreachable'), { code: 'ENETUNREACH' }))).toBe(true);
    expect(isTransientStreamTransportError(Object.assign(new Error('host unreachable'), { code: 'EHOSTUNREACH' }))).toBe(true);
    expect(isTransientStreamTransportError(new Error('EADDRNOTAVAIL: address not available, read'))).toBe(true);
    expect(isTransientStreamTransportError(new Error('Response does not match the HTTP/1.1 protocol (Invalid EOF state)'))).toBe(true);
    expect(isTransientStreamTransportError(Object.assign(new Error('invalid eof'), { code: 'HPE_INVALID_EOF_STATE' }))).toBe(true);
    expect(isTransientStreamTransportError(Object.assign(new Error('socket'), { code: 'UND_ERR_SOCKET' }))).toBe(true);
    expect(isTransientStreamTransportError(new TypeError('fetch failed'))).toBe(true);
    expect(isTransientStreamTransportError(new Error('other side closed'))).toBe(true);
    expect(isTransientStreamTransportError(new Error('socket hang up'))).toBe(true);
    expect(isTransientStreamTransportError(new StreamIdleTimeoutError('gemini', 60_000, 'idle', new Date()))).toBe(true);
    expect(isTransientStreamTransportError(Object.assign(new Error('rate limited'), { statusCode: 429 }))).toBe(true);
    expect(isTransientStreamTransportError(Object.assign(new Error('bad gateway'), { status: 502 }))).toBe(true);
    expect(isTransientStreamTransportError(new Error('HTTP 503 Service Unavailable'))).toBe(true);
    expect(isTransientStreamTransportError(Object.assign(new Error('timeout'), { response: { status: 504 } }))).toBe(true);
    expect(isTransientStreamTransportError(new Error('wrapped', { cause: Object.assign(new Error('socket closed'), { code: 'ECONNRESET' }) }))).toBe(true);
  });

  it('strictly returns false for user aborts and non-transient errors', () => {
    expect(isUserAbortError(new DOMException('The operation was aborted', 'AbortError'))).toBe(true);
    expect(isTransientStreamTransportError(new DOMException('The operation was aborted', 'AbortError'))).toBe(false);
    expect(isTransientStreamTransportError(Object.assign(new Error('aborted'), { code: 'ABORT_ERR' }))).toBe(false);
    expect(
      isTransientStreamTransportError(
        new Error('fetch failed', {
          cause: new DOMException('cancelled by user', 'AbortError'),
        }),
      ),
    ).toBe(false);

    expect(isTransientStreamTransportError(Object.assign(new Error('Bad Request'), { statusCode: 400 }))).toBe(false);
    expect(isTransientStreamTransportError(Object.assign(new Error('Unauthorized'), { statusCode: 401 }))).toBe(false);
    expect(isTransientStreamTransportError(new Error('Schema validation failed at field 42'))).toBe(false);
  });

  it('computes bounded exponential retry delays', () => {
    expect(computeTransientRetryDelayMs(0)).toBe(500);
    expect(computeTransientRetryDelayMs(1)).toBe(1500);
    expect(computeTransientRetryDelayMs(2)).toBe(4500);
    expect(computeTransientRetryDelayMs(3)).toBe(5000);
    expect(computeTransientRetryDelayMs(0, 100)).toBe(100);
    expect(computeTransientRetryDelayMs(1, 100)).toBe(300);
  });

  it('sleeps normally and resolves false immediately when aborted', async () => {
    expect(await sleepWithAbort(5)).toBe(true);

    const preAborted = new AbortController();
    preAborted.abort();
    expect(await sleepWithAbort(5_000, preAborted.signal)).toBe(false);

    const midController = new AbortController();
    const startedAt = Date.now();
    const waitPromise = sleepWithAbort(5_000, midController.signal);
    setTimeout(() => midController.abort(), 15);
    expect(await waitPromise).toBe(false);
    expect(Date.now() - startedAt).toBeLessThan(1_000);
  });
});
