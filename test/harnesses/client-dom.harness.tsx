import { afterEach, beforeEach } from 'bun:test';
import { type QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TRPCClientError, type TRPCLink } from '@trpc/client';
import { type AnyRouter, TRPCError } from '@trpc/server';
import { observable } from '@trpc/server/observable';
import { TRPC_ERROR_CODES_BY_KEY } from '@trpc/server/rpc';
import { Window } from 'happy-dom';
import { act, type ReactNode } from 'react';
import type { Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { apiTrpc, codingAgentsTrpc, trpc } from '@/client/lilka/service';
import { createQueryClient } from '@/client/lilka/service/query-client';

export { act };

export type TrpcOperationType = 'query' | 'mutation' | 'subscription';

export interface TrpcRecordedCall {
  type: TrpcOperationType;
  path: string;
  input: unknown;
}

export interface TrpcSubscriptionEmitter<TData = unknown> {
  next: (data: TData) => void;
  error: (error: unknown) => void;
  complete: () => void;
}

export interface TrpcHandlerContext<TInput = unknown> {
  type: TrpcOperationType;
  path: string;
  input: TInput;
  signal: AbortSignal | null | undefined;
  emit: TrpcSubscriptionEmitter;
}

export type TrpcHandler<TInput = any, TOutput = any> =
  | ((input: TInput, context: TrpcHandlerContext<TInput>) => TOutput | Promise<TOutput> | AsyncIterable<TOutput> | (() => void))
  | TOutput;

export type TrpcHandlerMap = Record<string, TrpcHandler>;

export interface CreateTrpcStubLinkOptions {
  /** Array to record intercepted operations into (defaults to a fresh array). */
  calls?: TrpcRecordedCall[];
  /** When true (default), unhandled tRPC operations error with `Unhandled tRPC operation: <type> <path>`. */
  strict?: boolean;
  /** Optional fallback handler invoked when `op.path` is not present in `handlers`. */
  fallback?: (call: TrpcRecordedCall, context: TrpcHandlerContext) => unknown | Promise<unknown>;
}

export type TrpcStubLink<TRouter extends AnyRouter = any> = TRPCLink<TRouter> & {
  readonly calls: TrpcRecordedCall[];
};

export interface InstallClientDomOptions {
  /** Initial window URL (defaults to `'http://localhost/'`). */
  url?: string;
  /** Initial state for `(prefers-reduced-motion: reduce)` (defaults to `false`). */
  reducedMotion?: boolean;
}

export interface ClientDomHandle {
  window: Window;
  document: Document;
  setReducedMotion: (enabled: boolean) => Promise<void>;
  cleanup: () => Promise<void>;
}

export interface RenderWithProvidersOptions {
  /** Initial route for MemoryRouter (defaults to `'/'`). Ignored when `routes` is provided. */
  route?: string;
  /** Initial route history entries for MemoryRouter (takes precedence over `route`). */
  routes?: string[];
  /** In-memory handlers for the local Lilka `trpc` router. */
  trpcHandlers?: TrpcHandlerMap;
  /** In-memory handlers for the remote `apiTrpc` router. */
  apiHandlers?: TrpcHandlerMap;
  /** In-memory handlers for the `codingAgentsTrpc` router. */
  codingAgentsHandlers?: TrpcHandlerMap;
  /** Initial `(prefers-reduced-motion: reduce)` state (defaults to `false` when installing fresh DOM). */
  reducedMotion?: boolean;
  /** Initial URL for the happy-dom `Window` (defaults to `'http://localhost/'`). */
  url?: string;
  /** Throw a diagnostic error on unhandled tRPC paths (defaults to `true`). */
  strictTrpc?: boolean;
  /** Custom `QueryClient` instance (defaults to `createQueryClient()` with `retry: false`). */
  queryClient?: QueryClient;
}

export interface RenderWithProvidersResult {
  container: HTMLDivElement;
  root: Root;
  queryClient: QueryClient;
  trpcCalls: TrpcRecordedCall[];
  apiCalls: TrpcRecordedCall[];
  codingAgentsCalls: TrpcRecordedCall[];
  rerender: (nextUi: ReactNode) => Promise<void>;
  unmount: () => Promise<void>;
  waitFor: <T = void>(assertion: () => T | Promise<T>, timeoutMs?: number) => Promise<T>;
  click: (target: Element | string) => Promise<void>;
  type: (target: Element | string, value: string) => Promise<void>;
  setReducedMotion: (enabled: boolean) => Promise<void>;
}

interface MountedEntry {
  root: Root;
  container: HTMLDivElement;
  queryClient: QueryClient;
  ownsQueryClient: boolean;
}

interface ControlledMediaQueryList extends MediaQueryList {
  _notify: () => void;
}

interface ActiveDomSession {
  window: Window;
  globalSnapshot: Map<string, PropertyDescriptor | undefined>;
  mountedEntries: Set<MountedEntry>;
  reducedMotionMatches: boolean;
  reducedMotionLists: Set<ControlledMediaQueryList>;
  setReducedMotion: (enabled: boolean) => Promise<void>;
}

const REDUCED_MOTION_REDUCE_RE = /\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/i;
const REDUCED_MOTION_NO_PREF_RE = /\(\s*prefers-reduced-motion\s*:\s*no-preference\s*\)/i;

/**
 * Every `globalThis` key assigned during `installClientDom`.
 * All descriptors are snapshotted before installation and restored verbatim on cleanup.
 */
const MANAGED_WINDOW_PROPERTIES = [
  'document',
  'navigator',
  'HTMLElement',
  'HTMLInputElement',
  'HTMLTextAreaElement',
  'HTMLButtonElement',
  'HTMLAnchorElement',
  'HTMLDialogElement',
  'HTMLSelectElement',
  'HTMLOptionElement',
  'HTMLFormElement',
  'HTMLDivElement',
  'HTMLSpanElement',
  'HTMLImageElement',
  'HTMLCanvasElement',
  'HTMLIFrameElement',
  'SVGElement',
  'Element',
  'Node',
  'Text',
  'Document',
  'DocumentFragment',
  'CharacterData',
  'Comment',
  'Event',
  'CustomEvent',
  'UIEvent',
  'MouseEvent',
  'KeyboardEvent',
  'PointerEvent',
  'FocusEvent',
  'InputEvent',
  'EventTarget',
  'MutationObserver',
  'ResizeObserver',
  'IntersectionObserver',
  'localStorage',
  'sessionStorage',
  'location',
  'history',
  'DOMParser',
  'XMLSerializer',
  'NodeFilter',
  'Range',
  'Selection',
  'CSSStyleDeclaration',
  'CSS',
  'DOMRect',
  'URL',
  'customElements',
  'devicePixelRatio',
  'innerWidth',
  'innerHeight',
] as const;

const BOUND_WINDOW_METHODS = ['getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'scrollTo'] as const;

let activeDomSession: ActiveDomSession | null = null;

function createFallbackResizeObserverClass() {
  return class StubResizeObserver {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
}

function createFallbackIntersectionObserverClass() {
  return class StubIntersectionObserver {
    readonly root = null;
    readonly rootMargin = '0px';
    readonly thresholds: readonly number[] = [0];
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
    takeRecords(): unknown[] {
      return [];
    }
  };
}

function createControlledMediaQueryList(browser: Window, query: string, readMatches: () => boolean): ControlledMediaQueryList {
  type ListenerEntry = ((event: MediaQueryListEvent) => void) | { handleEvent: (event: MediaQueryListEvent) => void };
  const changeListeners = new Set<ListenerEntry>();
  let onchangeHandler: ((this: MediaQueryList, ev: MediaQueryListEvent) => any) | null = null;

  const invokeListener = (listener: ListenerEntry, event: MediaQueryListEvent) => {
    if (typeof listener === 'function') {
      listener(event);
    } else if (typeof listener.handleEvent === 'function') {
      listener.handleEvent(event);
    }
  };

  const mql: ControlledMediaQueryList = {
    get media() {
      return query;
    },
    get matches() {
      return readMatches();
    },
    get onchange() {
      return onchangeHandler;
    },
    set onchange(handler) {
      onchangeHandler = handler;
    },
    addEventListener(type: string, listener: EventListenerOrEventListenerObject | null) {
      if (type === 'change' && listener) {
        changeListeners.add(listener as ListenerEntry);
      }
    },
    removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null) {
      if (type === 'change' && listener) {
        changeListeners.delete(listener as ListenerEntry);
      }
    },
    addListener(listener: ((this: MediaQueryList, ev: MediaQueryListEvent) => any) | null) {
      if (listener) {
        changeListeners.add(listener);
      }
    },
    removeListener(listener: ((this: MediaQueryList, ev: MediaQueryListEvent) => any) | null) {
      if (listener) {
        changeListeners.delete(listener);
      }
    },
    dispatchEvent(event: Event): boolean {
      if (event.type === 'change') {
        const mediaEvent = event as MediaQueryListEvent;
        onchangeHandler?.call(mql, mediaEvent);
        for (const listener of [...changeListeners]) {
          invokeListener(listener, mediaEvent);
        }
      }
      return true;
    },
    _notify() {
      const event = new browser.Event('change') as unknown as MediaQueryListEvent;
      Object.defineProperties(event, {
        matches: { value: readMatches(), enumerable: true, configurable: true },
        media: { value: query, enumerable: true, configurable: true },
      });
      mql.dispatchEvent(event);
    },
  };

  return mql;
}

function installBrowserPolyfills(browser: Window, session: ActiveDomSession): (query: string) => MediaQueryList {
  const browserRecord = browser as unknown as Record<string, unknown>;
  const nativeMatchMedia = typeof browser.matchMedia === 'function' ? browser.matchMedia.bind(browser) : null;

  const controllableMatchMedia = (query: string): MediaQueryList => {
    if (REDUCED_MOTION_REDUCE_RE.test(query)) {
      const mql = createControlledMediaQueryList(browser, query, () => session.reducedMotionMatches);
      session.reducedMotionLists.add(mql);
      return mql;
    }
    if (REDUCED_MOTION_NO_PREF_RE.test(query)) {
      const mql = createControlledMediaQueryList(browser, query, () => !session.reducedMotionMatches);
      session.reducedMotionLists.add(mql);
      return mql;
    }
    if (nativeMatchMedia) {
      return nativeMatchMedia(query) as unknown as MediaQueryList;
    }
    return createControlledMediaQueryList(browser, query, () => false);
  };

  browserRecord.matchMedia = controllableMatchMedia;

  if (typeof browserRecord.ResizeObserver !== 'function') {
    browserRecord.ResizeObserver = createFallbackResizeObserverClass();
  }
  if (typeof browserRecord.IntersectionObserver !== 'function') {
    browserRecord.IntersectionObserver = createFallbackIntersectionObserverClass();
  }

  const elementProto = browser.Element?.prototype as unknown as Record<string, unknown> | undefined;
  if (elementProto && typeof elementProto.scrollIntoView !== 'function') {
    elementProto.scrollIntoView = () => {};
  }

  const dialogProto = browser.HTMLDialogElement?.prototype as unknown as Record<string, unknown> | undefined;
  if (dialogProto) {
    if (typeof dialogProto.showModal !== 'function') {
      dialogProto.showModal = function showModal(this: HTMLDialogElement) {
        this.open = true;
        this.setAttribute('open', '');
      };
    }
    if (typeof dialogProto.close !== 'function') {
      dialogProto.close = function close(this: HTMLDialogElement, returnValue?: string) {
        if (returnValue !== undefined) {
          this.returnValue = returnValue;
        }
        this.open = false;
        this.removeAttribute('open');
        this.dispatchEvent(new browser.Event('close') as unknown as Event);
      };
    }
  }

  return controllableMatchMedia;
}

function setGlobalValue(snapshot: Map<string, PropertyDescriptor | undefined>, key: string, value: unknown): void {
  if (!snapshot.has(key)) {
    snapshot.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }
  const existing = snapshot.get(key);
  if (existing && existing.configurable === false) {
    if (existing.writable) {
      (globalThis as Record<string, unknown>)[key] = value;
    }
    return;
  }
  Object.defineProperty(globalThis, key, {
    value,
    configurable: true,
    writable: true,
    enumerable: true,
  });
}

function restoreGlobalDescriptors(snapshot: Map<string, PropertyDescriptor | undefined>): void {
  for (const [key, priorDescriptor] of snapshot) {
    if (priorDescriptor === undefined) {
      delete (globalThis as Record<string, unknown>)[key];
    } else if (priorDescriptor.configurable !== false) {
      Object.defineProperty(globalThis, key, priorDescriptor);
    } else if (priorDescriptor.writable && 'value' in priorDescriptor) {
      (globalThis as Record<string, unknown>)[key] = priorDescriptor.value;
    }
  }
}

function teardownPreviousSessionSync(previous: ActiveDomSession): void {
  const entries = [...previous.mountedEntries];
  previous.mountedEntries.clear();
  for (const entry of entries) {
    try {
      entry.root.unmount();
    } catch {
      // Best-effort synchronous cleanup when a prior session was not explicitly torn down.
    }
    entry.container.remove();
    if (entry.ownsQueryClient) {
      entry.queryClient.clear();
    }
  }
  void previous.window.happyDOM
    .abort()
    .catch(() => {})
    .finally(() => {
      void previous.window.happyDOM.close().catch(() => {});
    });
  restoreGlobalDescriptors(previous.globalSnapshot);
}

/**
 * Installs a fresh `happy-dom` window onto `globalThis`, snapshotting every mutated
 * property descriptor so `cleanupClientDom()` restores `globalThis` with zero leaks.
 */
export function installClientDom(options: InstallClientDomOptions = {}): ClientDomHandle {
  if (activeDomSession) {
    const previous = activeDomSession;
    activeDomSession = null;
    teardownPreviousSessionSync(previous);
  }

  const browser = new Window({ url: options.url ?? 'http://localhost/' });
  const globalSnapshot = new Map<string, PropertyDescriptor | undefined>();
  const mountedEntries = new Set<MountedEntry>();

  const session: ActiveDomSession = {
    window: browser,
    globalSnapshot,
    mountedEntries,
    reducedMotionMatches: options.reducedMotion ?? false,
    reducedMotionLists: new Set<ControlledMediaQueryList>(),
    setReducedMotion: async (enabled: boolean) => {
      const changed = session.reducedMotionMatches !== enabled;
      session.reducedMotionMatches = enabled;
      if (!changed) return;
      const notifyAll = () => {
        for (const mql of session.reducedMotionLists) {
          mql._notify();
        }
      };
      if (session.mountedEntries.size > 0) {
        await act(async () => {
          notifyAll();
        });
      } else {
        notifyAll();
      }
    },
  };

  const matchMedia = installBrowserPolyfills(browser, session);
  const browserRecord = browser as unknown as Record<string, unknown>;

  setGlobalValue(globalSnapshot, 'window', browser);
  setGlobalValue(globalSnapshot, 'self', browser);
  setGlobalValue(globalSnapshot, 'matchMedia', matchMedia);
  setGlobalValue(globalSnapshot, 'IS_REACT_ACT_ENVIRONMENT', true);

  for (const key of MANAGED_WINDOW_PROPERTIES) {
    if (key in browserRecord && browserRecord[key] !== undefined) {
      setGlobalValue(globalSnapshot, key, browserRecord[key]);
    }
  }

  for (const method of BOUND_WINDOW_METHODS) {
    const fn = browserRecord[method];
    if (typeof fn === 'function') {
      setGlobalValue(globalSnapshot, method, fn.bind(browser));
    }
  }

  activeDomSession = session;

  return {
    window: browser,
    document: browser.document as unknown as Document,
    setReducedMotion: session.setReducedMotion,
    cleanup: cleanupClientDom,
  };
}

/**
 * Unmounts all active React roots, aborts & closes the `happy-dom` window, and restores
 * every `globalThis` property descriptor modified by `installClientDom()`.
 */
export async function cleanupClientDom(): Promise<void> {
  const session = activeDomSession;
  if (!session) return;
  activeDomSession = null;

  try {
    const entries = [...session.mountedEntries];
    session.mountedEntries.clear();
    for (const entry of entries) {
      try {
        await act(async () => {
          entry.root.unmount();
        });
      } finally {
        entry.container.remove();
        if (entry.ownsQueryClient) {
          entry.queryClient.clear();
        }
      }
    }

    try {
      await session.window.happyDOM.abort();
    } finally {
      await session.window.happyDOM.close();
    }
  } finally {
    restoreGlobalDescriptors(session.globalSnapshot);
  }
}

/**
 * Registers `beforeEach` / `afterEach` lifecycle hooks with `bun:test` so every test in
 * the suite gets an isolated `happy-dom` window and guaranteed leak-free teardown.
 */
export function useClientDom(options?: InstallClientDomOptions): { getHandle: () => ClientDomHandle } {
  let handle: ClientDomHandle | null = null;
  beforeEach(() => {
    handle = installClientDom(options);
  });
  afterEach(async () => {
    handle = null;
    await cleanupClientDom();
  });
  return {
    getHandle: () => {
      if (!handle) {
        throw new Error('Client DOM is not active outside of a test case.');
      }
      return handle;
    },
  };
}

function toTrpcClientError(error: unknown): TRPCClientError<any> {
  if (error instanceof TRPCClientError) {
    return error;
  }
  if (error instanceof TRPCError) {
    const rpcCode = TRPC_ERROR_CODES_BY_KEY[error.code] ?? -32603;
    return new TRPCClientError(error.message, {
      cause: error,
      result: {
        error: {
          code: rpcCode,
          message: error.message,
          data: {
            code: error.code,
          },
        },
      },
    });
  }
  if (error instanceof Error) {
    return TRPCClientError.from(error);
  }
  return new TRPCClientError(typeof error === 'string' ? error : String(error));
}

function isAsyncIterable(value: unknown): value is AsyncIterable<unknown> {
  return value !== null && typeof value === 'object' && Symbol.asyncIterator in value;
}

/**
 * Creates a real `@trpc/client` `TRPCLink` backed by in-memory handlers — zero `mock.module`.
 * Intercepts queries, mutations, and subscriptions by `op.path` and records every call.
 */
export function createTrpcStubLink<TRouter extends AnyRouter = any>(
  handlers: TrpcHandlerMap = {},
  options: CreateTrpcStubLinkOptions = {},
): TrpcStubLink<TRouter> {
  const calls: TrpcRecordedCall[] = options.calls ?? [];
  const strict = options.strict ?? true;

  const link: TRPCLink<TRouter> = () => {
    return ({ op }) => {
      const recordedCall: TrpcRecordedCall = {
        type: op.type,
        path: op.path,
        input: op.input,
      };
      calls.push(recordedCall);

      return observable((observer) => {
        let closed = false;
        let teardown: (() => void) | null = null;
        let activeIterator: AsyncIterator<unknown> | null = null;

        const safeNext = (data: unknown) => {
          if (closed) return;
          observer.next({ result: { type: 'data', data } });
        };

        const safeError = (err: unknown) => {
          if (closed) return;
          closed = true;
          observer.error(toTrpcClientError(err));
        };

        const safeComplete = () => {
          if (closed) return;
          closed = true;
          if (op.type === 'subscription') {
            observer.next({ result: { type: 'stopped' } });
          }
          observer.complete();
        };

        const context: TrpcHandlerContext = {
          type: op.type,
          path: op.path,
          input: op.input,
          signal: op.signal,
          emit: {
            next: safeNext,
            error: safeError,
            complete: safeComplete,
          },
        };

        const resolveHandler = (): { handled: boolean; handler?: TrpcHandler } => {
          if (Object.hasOwn(handlers, op.path)) {
            return { handled: true, handler: handlers[op.path] };
          }
          return { handled: false };
        };

        const execute = async () => {
          if (closed || op.signal?.aborted) return;

          const { handled, handler } = resolveHandler();

          if (!handled) {
            if (options.fallback) {
              const fallbackResult = await options.fallback(recordedCall, context);
              if (closed) return;
              if (op.type === 'subscription') {
                observer.next({ result: { type: 'started' } });
                if (fallbackResult !== undefined) {
                  safeNext(fallbackResult);
                }
                safeComplete();
                return;
              }
              safeNext(fallbackResult);
              safeComplete();
              return;
            }
            if (strict) {
              safeError(new TRPCClientError(`Unhandled tRPC operation: ${op.type} ${op.path}`));
              return;
            }
            if (op.type === 'subscription') {
              observer.next({ result: { type: 'started' } });
              return;
            }
            // TanStack Query v5 rejects `undefined` as query data; return `null` in non-strict mode.
            safeNext(null);
            safeComplete();
            return;
          }

          if (op.type === 'subscription') {
            observer.next({ result: { type: 'started' } });
            const raw = typeof handler === 'function' ? await (handler as (input: unknown, ctx: TrpcHandlerContext) => unknown)(op.input, context) : handler;
            if (closed) {
              if (typeof raw === 'function') {
                (raw as () => void)();
              }
              return;
            }
            if (typeof raw === 'function') {
              teardown = raw as () => void;
              return;
            }
            if (isAsyncIterable(raw)) {
              const iterator = raw[Symbol.asyncIterator]();
              activeIterator = iterator;
              while (!closed) {
                const step = await iterator.next();
                if (closed || step.done) break;
                safeNext(step.value);
              }
              activeIterator = null;
              safeComplete();
              return;
            }
            if (raw !== undefined) {
              safeNext(raw);
              safeComplete();
            }
            return;
          }

          const data = typeof handler === 'function' ? await (handler as (input: unknown, ctx: TrpcHandlerContext) => unknown)(op.input, context) : handler;
          if (closed) return;
          safeNext(data);
          safeComplete();
        };

        void Promise.resolve()
          .then(execute)
          .catch((error) => {
            safeError(error);
          });

        return () => {
          closed = true;
          if (teardown) {
            const fn = teardown;
            teardown = null;
            fn();
          }
          if (activeIterator) {
            const iter = activeIterator;
            activeIterator = null;
            void iter.return?.();
          }
        };
      });
    };
  };

  return Object.assign(link, { calls }) as TrpcStubLink<TRouter>;
}

/**
 * Creates a production `createQueryClient()` instance configured with `retry: false`
 * on queries and mutations so failures surface immediately in tests.
 */
export function createTestQueryClient(): QueryClient {
  const queryClient = createQueryClient();
  const existing = queryClient.getDefaultOptions();
  queryClient.setDefaultOptions({
    ...existing,
    queries: {
      ...existing.queries,
      retry: false,
    },
    mutations: {
      ...existing.mutations,
      retry: false,
    },
  });
  return queryClient;
}

/**
 * Polls `assertion` until it passes or `timeoutMs` elapses, flushing React updates inside `act(...)`.
 */
export async function waitFor<T = void>(assertion: () => T | Promise<T>, timeoutMs = 2_000, intervalMs = 10): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;

  await act(async () => {
    await Promise.resolve();
  });

  while (true) {
    try {
      return await assertion();
    } catch (error) {
      lastError = error;
      if (Date.now() >= deadline) {
        throw lastError;
      }
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, intervalMs));
      });
    }
  }
}

function resolveElement(container: HTMLElement, target: Element | string, action: string): Element {
  if (typeof target === 'string') {
    const found = container.querySelector(target);
    if (!found) {
      throw new Error(`Cannot ${action}: no element matched selector "${target}".`);
    }
    return found;
  }
  if (!target) {
    throw new Error(`Cannot ${action}: target element is null or undefined.`);
  }
  return target;
}

/**
 * Mounts a React component inside a real `happy-dom` container wrapped with `<MemoryRouter>`,
 * `<trpc.Provider>`, `<apiTrpc.Provider>`, `<codingAgentsTrpc.Provider>`, and `<QueryClientProvider>`,
 * backed by in-memory `TRPCLink` stubs with zero `mock.module`.
 */
export async function renderWithProviders(ui: ReactNode, options: RenderWithProvidersOptions = {}): Promise<RenderWithProvidersResult> {
  if (!activeDomSession) {
    installClientDom({
      url: options.url,
      reducedMotion: options.reducedMotion,
    });
  } else {
    if (options.url && activeDomSession.window.location.href !== options.url) {
      activeDomSession.window.happyDOM.setURL(options.url);
    }
    if (options.reducedMotion !== undefined) {
      await activeDomSession.setReducedMotion(options.reducedMotion);
    }
  }

  const session = activeDomSession!;
  const activeWindow = session.window;
  const strict = options.strictTrpc ?? true;

  const trpcLink = createTrpcStubLink(options.trpcHandlers, { strict });
  const apiLink = createTrpcStubLink(options.apiHandlers, { strict });
  const codingAgentsLink = createTrpcStubLink(options.codingAgentsHandlers, { strict });

  const localClient = trpc.createClient({ links: [trpcLink] });
  const apiClient = apiTrpc.createClient({ links: [apiLink] });
  const codingAgentsClient = codingAgentsTrpc.createClient({ links: [codingAgentsLink] });

  const ownsQueryClient = options.queryClient === undefined;
  const queryClient = options.queryClient ?? createTestQueryClient();
  const initialEntries = options.routes ?? [options.route ?? '/'];

  const wrap = (node: ReactNode): ReactNode => (
    <trpc.Provider client={localClient} queryClient={queryClient}>
      <apiTrpc.Provider client={apiClient} queryClient={queryClient}>
        <codingAgentsTrpc.Provider client={codingAgentsClient} queryClient={queryClient}>
          <QueryClientProvider client={queryClient}>
            <MemoryRouter initialEntries={initialEntries}>{node}</MemoryRouter>
          </QueryClientProvider>
        </codingAgentsTrpc.Provider>
      </apiTrpc.Provider>
    </trpc.Provider>
  );

  // Lazily import `react-dom/client` AFTER happy-dom is installed on `globalThis` so
  // React's module-init DOM feature detection (`canUseDOM`, `isInputEventSupported`) sees a real DOM.
  const { createRoot } = await import('react-dom/client');

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const entry: MountedEntry = { root, container, queryClient, ownsQueryClient };
  session.mountedEntries.add(entry);

  await act(async () => {
    root.render(wrap(ui));
  });

  const rerender = async (nextUi: ReactNode): Promise<void> => {
    await act(async () => {
      root.render(wrap(nextUi));
    });
  };

  const unmount = async (): Promise<void> => {
    if (!session.mountedEntries.has(entry)) return;
    session.mountedEntries.delete(entry);
    try {
      await act(async () => {
        root.unmount();
      });
    } finally {
      container.remove();
      if (ownsQueryClient) {
        queryClient.clear();
      }
    }
  };

  const click = async (target: Element | string): Promise<void> => {
    const element = resolveElement(container, target, 'click');
    await act(async () => {
      if ('click' in element && typeof (element as HTMLElement).click === 'function') {
        (element as HTMLElement).click();
      } else {
        element.dispatchEvent(new activeWindow.MouseEvent('click', { bubbles: true, cancelable: true }) as unknown as Event);
      }
    });
  };

  const type = async (target: Element | string, value: string): Promise<void> => {
    const element = resolveElement(container, target, 'type');
    await act(async () => {
      const tagName = element.tagName.toUpperCase();
      const isTextArea = tagName === 'TEXTAREA';
      const isSelect = tagName === 'SELECT';
      const isInput = tagName === 'INPUT';
      if (!isInput && !isTextArea && !isSelect) {
        throw new Error(`Cannot type into <${element.tagName.toLowerCase()}>: expected input, textarea, or select.`);
      }
      const proto = isTextArea
        ? activeWindow.HTMLTextAreaElement.prototype
        : isSelect
          ? activeWindow.HTMLSelectElement.prototype
          : activeWindow.HTMLInputElement.prototype;
      const valueSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (valueSetter) {
        valueSetter.call(element, value);
      } else {
        (element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value = value;
      }
      if (!isSelect) {
        element.dispatchEvent(new activeWindow.Event('input', { bubbles: true }) as unknown as Event);
      }
      element.dispatchEvent(new activeWindow.Event('change', { bubbles: true }) as unknown as Event);
    });
  };

  return {
    container,
    root,
    queryClient,
    trpcCalls: trpcLink.calls,
    apiCalls: apiLink.calls,
    codingAgentsCalls: codingAgentsLink.calls,
    rerender,
    unmount,
    waitFor,
    click,
    type,
    setReducedMotion: session.setReducedMotion,
  };
}
