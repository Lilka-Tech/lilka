/**
 * Central registry of lazy route/surface chunk loaders.
 *
 * Problem this solves: every top-level page and workspace surface is loaded via
 * `React.lazy`, so the chunk (and its whole import tree) only starts downloading
 * when the route mounts on click. Because the tRPC hooks that call the server
 * live inside those components, the server is only hit *after* the chunk has
 * been downloaded, parsed and evaluated — producing a constant navigation delay
 * that is independent of data size.
 *
 * The functions below are the single source of truth for those dynamic imports.
 * `React.lazy(chunk.X)` and an eager prefetch (on hover/focus/idle) share the
 * exact same `import()` call, so the bundler dedupes them: prefetching warms the
 * module cache and the later `lazy()` resolves instantly.
 *
 * IMPORTANT: keep these factories referentially identical to what `lazy()`
 * receives. Do not wrap them in a way that changes the module specifier, or the
 * bundler will emit distinct requests and the cache-sharing benefit is lost.
 */

type DefaultExport<T> = { default: T };

// --- Top-level pages (routed in AppShell) ---
export const importProjectsPage = () =>
  import('@/client/lilka/features/projects/ProjectsPage.js').then((m) => ({ default: m.ProjectsPage }) as DefaultExport<typeof m.ProjectsPage>);

export const importProjectWorkspaceLayout = () =>
  import('@/client/lilka/features/projects/ProjectWorkspaceLayout.js').then(
    (m) => ({ default: m.ProjectWorkspaceLayout }) as DefaultExport<typeof m.ProjectWorkspaceLayout>,
  );

export const importConsolePage = () =>
  import('@/client/lilka/features/console/ConsolePage.js').then((m) => ({ default: m.ConsolePage }) as DefaultExport<typeof m.ConsolePage>);

export const importSettingsPage = () =>
  import('@/client/lilka/features/settings/SettingsPage.js').then((m) => ({ default: m.SettingsPage }) as DefaultExport<typeof m.SettingsPage>);

export const importSharedConversationPage = () =>
  import('@/client/lilka/features/chat/SharedConversationPage.js').then(
    (m) => ({ default: m.SharedConversationPage }) as DefaultExport<typeof m.SharedConversationPage>,
  );

export const importLogsPage = () =>
  import('@/client/lilka/features/logs/LogsPage.js').then((m) => ({ default: m.LogsPage }) as DefaultExport<typeof m.LogsPage>);

export const importMarketPage = () =>
  import('@/client/lilka/features/console/views/MarketView/index.js').then((m) => ({ default: m.MarketView }) as DefaultExport<typeof m.MarketView>);

export const importConnectorsPage = () =>
  import('@/client/lilka/features/connectors/ConnectorsPage.js').then((m) => ({ default: m.ConnectorsPage }) as DefaultExport<typeof m.ConnectorsPage>);

// --- Project workspace surfaces (routed in ProjectWorkspaceLayout) ---
export const importProjectWorkPage = () =>
  import('@/client/lilka/features/projects/views/ProjectWorkPage.js').then((m) => ({ default: m.ProjectWorkPage }) as DefaultExport<typeof m.ProjectWorkPage>);

export const importHarnessLayout = () =>
  import('@/client/lilka/features/projects/harness/HarnessLayout.js').then((m) => ({ default: m.HarnessLayout }) as DefaultExport<typeof m.HarnessLayout>);

/** Named prefetch targets, used both for idle warm-up and hover prefetch. */
export const routeChunkLoaders = {
  projects: importProjectsPage,
  projectWorkspace: importProjectWorkspaceLayout,
  projectWork: importProjectWorkPage,
  harness: importHarnessLayout,
  console: importConsolePage,
  settings: importSettingsPage,
  marketplace: importMarketPage,
  connectors: importConnectorsPage,
  logs: importLogsPage,
  sharedConversation: importSharedConversationPage,
} as const;

export type RouteChunkKey = keyof typeof routeChunkLoaders;

// Track chunks already requested so repeated hover/idle triggers are cheap no-ops.
const requested = new Map<RouteChunkKey, Promise<void>>();

/** Hover/focus callers share a request; background queues wait for its evaluation. */
export function prefetchRouteChunk(key: RouteChunkKey): Promise<void> {
  const existing = requested.get(key);
  if (existing) return existing;
  const pending = Promise.resolve()
    .then(() => routeChunkLoaders[key]())
    .then(() => undefined)
    .catch(() => {
      requested.delete(key);
    });
  requested.set(key, pending);
  return pending;
}

type IdleHandle = { cancel: () => void };

/** Schedule work when the browser is idle, with a timeout fallback for engines
 * (and jsdom in tests) without `requestIdleCallback`. */
export function onIdle(callback: () => void, timeoutMs = 1500): IdleHandle {
  const ric = (globalThis as { requestIdleCallback?: (cb: IdleRequestCallback, opts?: { timeout: number }) => number }).requestIdleCallback;
  if (typeof ric === 'function') {
    const id = ric(() => callback(), { timeout: timeoutMs });
    const cic = (globalThis as { cancelIdleCallback?: (handle: number) => void }).cancelIdleCallback;
    return { cancel: () => cic?.(id) };
  }
  const id = setTimeout(callback, 0);
  return { cancel: () => clearTimeout(id) };
}

/** Prefetch several chunks during idle time (e.g. likely next destinations). */
export function prefetchRouteChunksIdle(keys: RouteChunkKey[], timeoutMs = 1500): IdleHandle {
  let cancelled = false;
  let pending: IdleHandle | undefined;
  let index = 0;
  const next = () => {
    if (cancelled || index >= keys.length) return;
    pending = onIdle(() => {
      if (cancelled) return;
      void prefetchRouteChunk(keys[index++]).finally(next);
    }, timeoutMs);
  };
  next();
  return {
    cancel: () => {
      cancelled = true;
      pending?.cancel();
    },
  };
}
