import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

const downloadCalls: Array<{ presetId: string; activateAsDefault?: boolean }> = [];
const mockModelsResponse = {
  ollamaAvailable: true,
  models: [
    {
      id: 'onnx:Xenova/multilingual-e5-small',
      engine: 'local-onnx' as const,
      modelName: 'Xenova/multilingual-e5-small',
      displayName: 'Multilingual E5 Small',
      slot: 'embeddings' as const,
      descriptionKey: 'localModels.preset.multilingualE5Small',
      sizeLabel: '~118 MB',
      approximateBytes: 118 * 1024 * 1024,
      recommended: true,
      dimension: 384,
      languages: 'PT · EN · ES · 100+',
      installed: false,
      catalogModelId: null,
      isActiveDefault: false,
      downloading: false,
      stage: 'idle' as const,
      progress: 0,
      receivedBytes: 0,
      totalBytes: 118 * 1024 * 1024,
      error: null,
    },
    {
      id: 'onnx:Xenova/all-MiniLM-L6-v2',
      engine: 'local-onnx' as const,
      modelName: 'Xenova/all-MiniLM-L6-v2',
      displayName: 'all-MiniLM-L6-v2',
      slot: 'embeddings' as const,
      descriptionKey: 'localModels.preset.allMiniLm',
      sizeLabel: '~23 MB',
      approximateBytes: 23 * 1024 * 1024,
      recommended: false,
      dimension: 384,
      languages: 'EN',
      installed: false,
      catalogModelId: null,
      isActiveDefault: false,
      downloading: true,
      stage: 'downloading' as const,
      progress: 45,
      receivedBytes: 10 * 1024 * 1024,
      totalBytes: 23 * 1024 * 1024,
      error: null,
    },
  ],
};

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
      listLocalModels: {
        useQuery: () => ({ data: mockModelsResponse, isLoading: false, isError: false, refetch: async () => undefined }),
      },
      downloadLocalModel: {
        useMutation: () => ({
          isPending: false,
          error: null,
          mutate: (input: { presetId: string; activateAsDefault?: boolean }) => downloadCalls.push(input),
        }),
      },
      cancelLocalModelDownload: { useMutation: () => ({ isPending: false, error: null, mutate: () => undefined }) },
      activateLocalModel: { useMutation: () => ({ isPending: false, error: null, mutate: () => undefined }) },
      deleteLocalModel: { useMutation: () => ({ isPending: false, error: null, mutate: () => undefined }) },
    },
  },
}));

const { LocalModelDownloadDialog } = await import('@/client/lilka/features/console/views/SettingsView/tabs/LocalModelDownloadDialog');

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  downloadCalls.length = 0;
  const browser = new Window();
  // happy-dom implements HTMLDialogElement without showModal/close on some versions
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

it('renders download button and progress bar, and calls downloadLocalModel with activateAsDefault', async () => {
  await act(async () => {
    root.render(<LocalModelDownloadDialog open slot="embeddings" onClose={() => undefined} />);
  });

  expect(container.textContent).toContain('Multilingual E5 Small');
  expect(container.textContent).toContain('45%');

  const downloadRow = container.querySelector('[data-testid="local-model-row-onnx:Xenova/multilingual-e5-small"]')!;
  const downloadBtn = downloadRow.querySelector('button')!;
  expect(downloadBtn.textContent).toContain('Download & use');
  await act(async () => downloadBtn.click());
  expect(downloadCalls).toEqual([{ presetId: 'onnx:Xenova/multilingual-e5-small', activateAsDefault: true }]);
});
