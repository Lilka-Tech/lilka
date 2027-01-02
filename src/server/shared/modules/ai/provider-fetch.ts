// Bun aliases the bare 'undici' specifier to its native fetch; the explicit entry loads the npm transport.
import { Agent, Dispatcher, Request as UndiciRequest, fetch as undiciFetch } from 'undici/index.js';
import { assertModelInvocationAllowed } from './closed-model-selection';

let defaultProviderDispatcher: Agent | undefined;
let loopbackProviderDispatcher: Agent | undefined;

function extractRequestUrl(input: Parameters<typeof globalThis.fetch>[0]): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return typeof input.url === 'string' ? input.url : '';
}

const PRIVATE_IPV4_RE = /^(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$/;

export function isLocalHttpUrl(url: string): boolean {
  if (!url.toLowerCase().startsWith('http://')) return false;
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (!host) return false;
    return (
      host === '127.0.0.1' ||
      host === 'localhost' ||
      host === '::1' ||
      host === '[::1]' ||
      host.endsWith('.local') ||
      PRIVATE_IPV4_RE.test(host) ||
      !host.includes('.')
    );
  } catch {
    return false;
  }
}

function shouldUseNativeHttpsTransport(input: Parameters<typeof globalThis.fetch>[0], init?: Parameters<typeof globalThis.fetch>[1]): boolean {
  if ((init as { dispatcher?: unknown } | undefined)?.dispatcher) return false;
  if (input instanceof UndiciRequest) return false;
  return extractRequestUrl(input).toLowerCase().startsWith('https://');
}

/** Dedicated Undici pool without stale keep-alive reuse under Bun's TLS shim (prevents ECONNRESET). */
function getDefaultProviderDispatcher(): Agent {
  defaultProviderDispatcher ??= new Agent({
    pipelining: 0,
    keepAliveTimeout: 1,
    keepAliveMaxTimeout: 1,
    keepAliveTimeoutThreshold: 1_000,
    connectTimeout: 15_000,
    headersTimeout: 300_000,
  });
  return defaultProviderDispatcher;
}

/** Local/LAN inference servers (MLX / llm-inner / Ollama) may legitimately prefill or think >60s before headers/chunks; let Lilka's AbortSignal and stream idle timeout govern deadlines. */
function getLoopbackProviderDispatcher(): Agent {
  loopbackProviderDispatcher ??= new Agent({
    pipelining: 0,
    keepAliveTimeout: 1,
    keepAliveMaxTimeout: 1,
    keepAliveTimeoutThreshold: 1_000,
    connectTimeout: 15_000,
    headersTimeout: 0,
    bodyTimeout: 0,
  });
  return loopbackProviderDispatcher;
}

/** Observe this fetch's transport errors without replacing the shared pool or replaying a request. */
class ErrorObservingDispatcher extends Dispatcher {
  constructor(
    private readonly target: Dispatcher,
    private readonly observeError: (error: Error) => void,
  ) {
    super();
  }
  dispatch(options: Dispatcher.DispatchOptions, handler: Dispatcher.DispatchHandler): boolean {
    const observer = this.observeError;
    const observed = Object.create(handler) as Dispatcher.DispatchHandler;
    observed.onError = function (error) {
      observer(error);
      handler.onError?.call(this, error);
    };
    return this.target.dispatch(options, observed);
  }
}

function ensureCloseConnectionHeader(headersInit: Parameters<typeof undiciFetch>[1] extends { headers?: infer H } ? H : unknown): Headers {
  const headers = new Headers(headersInit as HeadersInit | undefined);
  if (!headers.has('connection')) {
    headers.set('connection', 'close');
  }
  return headers;
}

/**
 * Native HTTPS transport uses Bun's BoringSSL + HTTP/2 stack. Never inject
 * HTTP/1.1 `Connection: close` here: RFC 9113 forbids connection-specific
 * headers on HTTP/2 and causes SSE streams (e.g. Gemini) to hang indefinitely.
 */
function fetchViaNativeHttps(input: Parameters<typeof globalThis.fetch>[0], init?: Parameters<typeof globalThis.fetch>[1]): Promise<Response> {
  return globalThis.fetch(input, init);
}

function applyDefaultCloseHeader(input: Parameters<typeof globalThis.fetch>[0], options: Parameters<typeof undiciFetch>[1]): Parameters<typeof undiciFetch>[1] {
  if (options?.dispatcher) return options;
  const baseHeaders = options?.headers ?? (input instanceof UndiciRequest ? input.headers : undefined);
  return { ...options, headers: [...ensureCloseConnectionHeader(baseHeaders)] } as Parameters<typeof undiciFetch>[1];
}

async function resolveMergedBody(merged: Request): Promise<BodyInit | null | undefined> {
  if (!merged.body) return undefined;
  return merged.keepalive ? new Uint8Array(await merged.arrayBuffer()) : merged.body;
}

async function convertNativeRequestToUndici(
  input: Request,
  init: Parameters<typeof globalThis.fetch>[1],
  options: Parameters<typeof undiciFetch>[1],
): Promise<{ request: Parameters<typeof undiciFetch>[0]; options: Parameters<typeof undiciFetch>[1]; signal: AbortSignal | null | undefined }> {
  if (init?.body == null && (input.bodyUsed || input.body?.locked)) throw new TypeError('Cannot fetch a consumed or locked Request body');
  const merged = new globalThis.Request(input, init);
  const body = await resolveMergedBody(merged);
  const nextOptions = {
    ...options,
    method: merged.method,
    headers: [...merged.headers],
    signal: merged.signal,
    body,
    duplex: 'half',
    cache: merged.cache,
    credentials: merged.credentials,
    integrity: merged.integrity,
    keepalive: merged.keepalive,
    mode: merged.mode,
    redirect: merged.redirect,
    referrer: merged.referrer,
    referrerPolicy: merged.referrerPolicy,
  } as Parameters<typeof undiciFetch>[1];
  return { request: merged.url, options: nextOptions, signal: merged.signal };
}

async function normalizeUndiciRequest(
  input: Parameters<typeof globalThis.fetch>[0],
  init?: Parameters<typeof globalThis.fetch>[1],
): Promise<{ request: Parameters<typeof undiciFetch>[0]; options: Parameters<typeof undiciFetch>[1]; signal: AbortSignal | null | undefined }> {
  let request: Parameters<typeof undiciFetch>[0] = input as Parameters<typeof undiciFetch>[0];
  let options = init as Parameters<typeof undiciFetch>[1];
  let signal = init?.signal;
  // Native Request and npm Undici Request have different private brands, even under Node.
  if (input instanceof globalThis.Request && !(input instanceof UndiciRequest)) {
    ({ request, options, signal } = await convertNativeRequestToUndici(input, init, options));
  } else if (init?.signal === undefined && input instanceof UndiciRequest) signal = input.signal;
  return { request, options: applyDefaultCloseHeader(input, options), signal };
}

/** Keep provider transport failures inside JavaScript error boundaries; use Bun's native HTTP/2 BoringSSL transport for HTTPS to avoid Bun's node:tls + Undici EOF hangs. */
export const providerFetch = (async (input: Parameters<typeof globalThis.fetch>[0], init?: Parameters<typeof globalThis.fetch>[1]) => {
  assertModelInvocationAllowed('provider_request');
  if (shouldUseNativeHttpsTransport(input, init)) return fetchViaNativeHttps(input, init);
  const { request, options, signal } = await normalizeUndiciRequest(input, init);
  let transportError: Error | undefined;
  let rejectBody: ((error: Error) => void) | undefined;
  const defaultDispatcher = isLocalHttpUrl(extractRequestUrl(input)) ? getLoopbackProviderDispatcher() : getDefaultProviderDispatcher();
  const dispatcher = new ErrorObservingDispatcher(options?.dispatcher ?? defaultDispatcher, (error) => {
    transportError = error;
    rejectBody?.(error);
  });
  const response = await undiciFetch(request, { ...options, dispatcher });
  const wrap = (body: ReadableStream<Uint8Array> | null) => {
    const wrapped = new globalThis.Response(body, { status: response.status, statusText: response.statusText, headers: [...response.headers] });
    const decorate = (result: Response): Response => {
      for (const key of ['url', 'redirected', 'type'] as const) Object.defineProperty(result, key, { value: response[key], enumerable: true });
      const clone = result.clone.bind(result);
      Object.defineProperty(result, 'clone', { value: () => decorate(clone()) });
      return result;
    };
    return decorate(wrapped);
  };
  if (!response.body) return wrap(null);

  // Bun's node:stream.isReadable does not recognize web streams. Undici's abort
  // path consequently closes the socket without erroring an already returned body.
  const reader = response.body.getReader();
  let finished = false;
  let abort: () => void;
  const cleanup = () => {
    signal?.removeEventListener('abort', abort);
    rejectBody = undefined;
  };
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const fail = (reason: unknown) => {
        if (finished) return;
        finished = true;
        cleanup();
        controller.error(reason);
        void reader.cancel(reason).catch(() => undefined);
      };
      rejectBody = fail;
      abort = () => fail(signal?.reason ?? new DOMException('The operation was aborted.', 'AbortError'));
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) abort();
      else if (transportError) fail(transportError);
    },
    async pull(controller) {
      try {
        const next = await reader.read();
        if (finished) return;
        if (next.done) {
          finished = true;
          cleanup();
          controller.close();
        } else controller.enqueue(next.value);
      } catch (error) {
        if (!finished) {
          finished = true;
          cleanup();
          controller.error(error);
        }
      }
    },
    async cancel(reason) {
      finished = true;
      cleanup();
      await reader.cancel(reason);
    },
  });
  return wrap(body);
}) as unknown as typeof globalThis.fetch;
