// Bun aliases the bare 'undici' specifier to its native fetch; the explicit entry loads the npm transport.
import { Dispatcher, getGlobalDispatcher, Request as UndiciRequest, fetch as undiciFetch } from 'undici/index.js';
import { assertModelInvocationAllowed } from './closed-model-selection';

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

/** Keep provider transport failures inside JavaScript error boundaries instead of Bun's native fetch. */
export const providerFetch = (async (input: Parameters<typeof globalThis.fetch>[0], init?: Parameters<typeof globalThis.fetch>[1]) => {
  assertModelInvocationAllowed('provider_request');
  let request: Parameters<typeof undiciFetch>[0] = input as Parameters<typeof undiciFetch>[0];
  let options = init as Parameters<typeof undiciFetch>[1];
  let signal = init?.signal;
  // Native Request and npm Undici Request have different private brands, even under Node.
  if (input instanceof globalThis.Request && !(input instanceof UndiciRequest)) {
    if (init?.body == null && (input.bodyUsed || input.body?.locked)) throw new TypeError('Cannot fetch a consumed or locked Request body');
    const merged = new globalThis.Request(input, init);
    signal = merged.signal;
    request = merged.url;
    options = {
      ...options,
      method: merged.method,
      headers: [...merged.headers],
      signal,
      body: merged.body ? (merged.keepalive ? new Uint8Array(await merged.arrayBuffer()) : merged.body) : undefined,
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
  } else if (init?.signal === undefined && input instanceof UndiciRequest) signal = input.signal;
  let transportError: Error | undefined;
  let rejectBody: ((error: Error) => void) | undefined;
  const dispatcher = new ErrorObservingDispatcher(options?.dispatcher ?? getGlobalDispatcher(), (error) => {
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
