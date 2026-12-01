import type { DiffLine } from '@/server/lilka/projects/worktrees/domain/file-change.types';
import type { DiffSyntaxToken } from './diffSyntaxHighlight';

type Request = { lines: DiffLine[]; filePath: string; resolve: (tokens: DiffSyntaxToken[][]) => void };

/** Bounded so long sessions with many files do not grow the content cache unbounded. */
const CONTENT_CACHE_LIMIT = 400;

/** Stable content signature so a referentially-new but identical hunk (e.g. a diff
 *  refetch after a filesystem event) reuses cached tokens instead of re-highlighting
 *  from scratch, which otherwise flashes the diff back to plain text. */
export function diffContentSignature(lines: DiffLine[], filePath: string): string {
  let body = '';
  for (const line of lines) body += `${line.type}${line.content}\n`;
  return `${filePath}\u0000${body}`;
}

export function createDiffSyntaxHighlightClient(createWorker: () => Promise<Worker>) {
  let workerPromise: Promise<Worker> | undefined;
  let sequence = 0;
  let activeId: number | undefined;
  const pending = new Map<number, Request>();
  // Query objects survive panel remounts; weak keys release old source with the query.
  const cache = new WeakMap<DiffLine[], { filePath: string; tokens: DiffSyntaxToken[][] }>();
  // Content-keyed cache survives new array identities (refetches) for the same diff.
  // Bounded so long sessions with many files do not grow unbounded.
  const contentCache = new Map<string, DiffSyntaxToken[][]>();

  function rememberContent(signature: string, tokens: DiffSyntaxToken[][]) {
    if (contentCache.has(signature)) contentCache.delete(signature);
    contentCache.set(signature, tokens);
    if (contentCache.size > CONTENT_CACHE_LIMIT) {
      const oldest = contentCache.keys().next().value;
      if (oldest !== undefined) contentCache.delete(oldest);
    }
  }

  function failPending() {
    for (const request of pending.values()) request.resolve([]);
    pending.clear();
    activeId = undefined;
    workerPromise = undefined;
  }

  function getWorker(): Promise<Worker> {
    if (workerPromise) return workerPromise;
    workerPromise = createWorker()
      .then((worker) => {
        worker.onmessage = (event: MessageEvent<{ id: number; tokens: DiffSyntaxToken[][] }>) => {
          const request = pending.get(event.data.id);
          if (request) {
            cache.set(request.lines, { filePath: request.filePath, tokens: event.data.tokens });
            rememberContent(diffContentSignature(request.lines, request.filePath), event.data.tokens);
            request.resolve(event.data.tokens);
            pending.delete(event.data.id);
          }
          activeId = undefined;
          dispatchNext();
        };
        worker.onerror = () => {
          worker.terminate();
          failPending();
        };
        return worker;
      })
      .catch((error) => {
        failPending();
        throw error;
      });
    return workerPromise;
  }

  function dispatchNext() {
    if (activeId !== undefined) return;
    const next = pending.entries().next().value;
    if (!next) return;
    const [id, request] = next;
    activeId = id;
    void getWorker()
      .then((worker) => {
        if (pending.has(id)) worker.postMessage({ id, lines: request.lines, filePath: request.filePath });
        else {
          activeId = undefined;
          dispatchNext();
        }
      })
      .catch(() => failPending());
  }

  /** One lazy worker and one in-flight hunk avoid blocking UI or parsing cancelled queues. */
  function requestDiffSyntaxHighlight(lines: DiffLine[], filePath: string): { result: Promise<DiffSyntaxToken[][]>; cancel: () => void } {
    const cached = cache.get(lines);
    if (cached?.filePath === filePath) return { result: Promise.resolve(cached.tokens), cancel: () => {} };
    // A refetch produces a new array identity for the same diff; reuse tokens by
    // content so the view never flashes back to plain text and re-highlights.
    const signature = diffContentSignature(lines, filePath);
    const byContent = contentCache.get(signature);
    if (byContent) {
      cache.set(lines, { filePath, tokens: byContent });
      return { result: Promise.resolve(byContent), cancel: () => {} };
    }
    const id = ++sequence;
    const result = new Promise<DiffSyntaxToken[][]>((resolve) => pending.set(id, { lines, filePath, resolve }));
    dispatchNext();
    return {
      result,
      cancel: () => {
        pending.get(id)?.resolve([]);
        pending.delete(id);
      },
    };
  }

  return requestDiffSyntaxHighlight;
}

export const requestDiffSyntaxHighlight = createDiffSyntaxHighlightClient(async () => {
  const { default: DiffSyntaxWorker } = await import('./diffSyntaxHighlight.worker?worker');
  return new DiffSyntaxWorker();
});
