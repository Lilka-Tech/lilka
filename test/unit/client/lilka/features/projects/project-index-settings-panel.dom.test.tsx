import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

const reindexCalls: Array<{ projectId: string }> = [];

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      modelRouter: { queryModels: { invalidate: async () => undefined } },
      userSettingsRouter: { queryUserSettings: { invalidate: async () => undefined } },
      knowledgeLabsRouter: {
        getEmbeddingSettings: { invalidate: async () => undefined },
        getProjectIndexStatus: { invalidate: async () => undefined },
      },
    }),
    modelRouter: {
      listLocalModels: { useQuery: () => ({ data: { ollamaAvailable: false, models: [] }, isLoading: false, isError: false, refetch: async () => undefined }) },
      downloadLocalModel: { useMutation: () => ({ isPending: false, error: null, mutate: () => undefined }) },
      cancelLocalModelDownload: { useMutation: () => ({ isPending: false, error: null, mutate: () => undefined }) },
      activateLocalModel: { useMutation: () => ({ isPending: false, error: null, mutate: () => undefined }) },
      deleteLocalModel: { useMutation: () => ({ isPending: false, error: null, mutate: () => undefined }) },
    },
    knowledgeLabsRouter: {
      getProjectIndexStatus: {
        useQuery: () => ({
          isLoading: false,
          isError: false,
          refetch: async () => undefined,
          data: {
            labId: 'lab-default',
            enabled: true,
            autoIngestConversations: false,
            totalSources: 12,
            readySources: 12,
            staleSources: 2,
            totalChunks: 48,
            lastIndexedAt: '2026-12-29T12:00:00.000Z',
            byOrigin: {
              dotagents: { indexed: 5, pending: 1, total: 6 },
              conversation: { indexed: 3, pending: 0, total: 3 },
              task: { indexed: 2, pending: 0, total: 2 },
              memory: { indexed: 1, pending: 0, total: 1 },
              chronicle: { indexed: 1, pending: 0, total: 1 },
            },
            retrievalMode: 'hybrid' as const,
            embeddingModel: 'Xenova/multilingual-e5-small',
            embeddingProvider: 'local-onnx',
            embeddingDimension: 384,
          },
        }),
      },
      updateProjectIndexSettings: { useMutation: () => ({ isPending: false, error: null, mutate: () => undefined }) },
      reindexProjectIndex: {
        useMutation: () => ({
          isPending: false,
          data: null,
          error: null,
          mutate: (input: { projectId: string }) => reindexCalls.push(input),
        }),
      },
      searchProjectIndex: { useQuery: () => ({ data: null, isFetching: false }) },
    },
  },
}));

const { ProjectIndexSettingsPanel } = await import('@/client/lilka/features/projects/harness/sections/ProjectIndexSettingsPanel');

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  reindexCalls.length = 0;
  const browser = new Window();
  if (!browser.HTMLDialogElement.prototype.showModal) {
    browser.HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute('open', '');
    };
  }
  if (!browser.HTMLDialogElement.prototype.close) {
    browser.HTMLDialogElement.prototype.close = function () {
      this.removeAttribute('open');
    };
  }
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    Node: browser.Node,
    HTMLElement: browser.HTMLElement,
    HTMLDialogElement: browser.HTMLDialogElement,
    Event: browser.Event,
    MouseEvent: browser.MouseEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

it('renders all 5 origins, stale warning, hybrid badge, and triggers reindex', async () => {
  await act(async () => {
    root.render(<ProjectIndexSettingsPanel projectId="proj-1" />);
  });

  expect(container.textContent).toContain('Project Index');
  expect(container.textContent).toContain('.agents');
  expect(container.textContent).toContain('Chats');
  expect(container.textContent).toContain('Tasks');
  expect(container.textContent).toContain('Facts & Memories');
  expect(container.textContent).toContain('History');
  expect(container.textContent).toContain('5/6');
  expect(container.textContent).toContain('2 sources are outdated');
  expect(container.textContent).toContain('Xenova/multilingual-e5-small');

  const reindexBtn = [...container.querySelectorAll('button')].find((b) => b.textContent?.includes('Reindex now'))!;
  await act(async () => reindexBtn.click());
  expect(reindexCalls).toEqual([{ projectId: 'proj-1' }]);
});
