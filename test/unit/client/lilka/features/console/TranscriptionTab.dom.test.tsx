import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';

const writes: any[] = [];
let savedSettings: any = {
  id: 'settings',
  transcriptionModelId: 'model-whisper-base',
  transcriptionCredentialId: null,
  transcriptionLanguage: null,
};
const catalogModels = [
  {
    id: 'model-whisper-base',
    name: 'base',
    interactionKind: 'transcription',
    provider: {
      id: 'prov-whisper',
      name: 'whisper-local',
      billingMode: 'local',
    },
  },
  {
    id: 'model-whisper-tiny',
    name: 'tiny',
    interactionKind: 'transcription',
    provider: {
      id: 'prov-whisper',
      name: 'whisper-local',
      billingMode: 'local',
    },
  },
  {
    id: 'model-remote',
    name: 'whisper-1',
    interactionKind: 'transcription',
    provider: { id: 'prov-openai', name: 'openai', billingMode: 'metered' },
  },
  {
    id: 'model-chat',
    name: 'gpt-4o',
    interactionKind: 'generative',
    provider: { id: 'prov-openai', name: 'openai', billingMode: 'metered' },
  },
];
const providers = [
  {
    id: 'prov-whisper',
    name: 'whisper-local',
    baseUrl: 'local://whisper',
    credentials: [],
  },
  {
    id: 'prov-openai',
    name: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    hasApiKey: true,
    credentials: [{ id: 'key-1', name: 'Work key', configured: true }],
  },
];

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      userSettingsRouter: { queryUserSettings: { invalidate: async () => {} } },
      modelRouter: { queryModels: { invalidate: async () => {} } },
      knowledgeLabsRouter: {
        getEmbeddingSettings: { invalidate: async () => {} },
        getProjectIndexStatus: { invalidate: async () => {} },
      },
    }),
    modelRouter: {
      queryModels: {
        useQuery: () => ({
          data: catalogModels,
          isLoading: false,
          isError: false,
        }),
      },
      listLocalModels: {
        useQuery: () => ({ data: { ollamaAvailable: false, models: [] }, isLoading: false, isError: false, refetch: async () => {} }),
      },
      downloadLocalModel: { useMutation: () => ({ mutate: () => {}, isPending: false, error: null }) },
      cancelLocalModelDownload: { useMutation: () => ({ mutate: () => {}, isPending: false, error: null }) },
      activateLocalModel: { useMutation: () => ({ mutate: () => {}, isPending: false, error: null }) },
      deleteLocalModel: { useMutation: () => ({ mutate: () => {}, isPending: false, error: null }) },
    },
    providerRouter: {
      queryProviders: {
        useQuery: () => ({ data: providers, isLoading: false, isError: false }),
      },
    },
    userSettingsRouter: {
      queryUserSettings: { useQuery: () => ({ data: savedSettings }) },
      updateUserSettings: {
        useMutation: () => ({
          mutate: (input: unknown) => writes.push(input),
          isPending: false,
          isError: false,
          isSuccess: false,
        }),
      },
    },
  },
}));

it('lists only transcription models from Console › Models and handles local Whisper download consent', async () => {
  writes.length = 0;
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const previousFetch = globalThis.fetch;
  const requests: Array<{ url: string; method: string; body: unknown }> = [];
  let downloading = false;
  globalThis.fetch = (async (url, options) => {
    const value = String(url);
    requests.push({
      url: value,
      method: options?.method || 'GET',
      body: options?.body,
    });
    if (value.includes('/health')) return Response.json({ ffmpeg: true, whisper: true });
    if (options?.method === 'POST') {
      downloading = true;
      return Response.json({ accepted: true }, { status: 202 });
    }
    if (options?.method === 'DELETE') {
      downloading = false;
      return Response.json({ cancelled: true });
    }
    return Response.json([
      {
        model: 'base',
        available: false,
        downloading,
        source: 'https://official.invalid/base.pt',
        receivedBytes: 10,
        totalBytes: 100,
        error: null,
      },
    ]);
  }) as typeof fetch;

  const { createRoot } = await import('react-dom/client');
  const { TranscriptionSettingsBody } = await import('@/client/lilka/features/settings/TranscriptionSettings');
  const host = browser.document.createElement('div');
  browser.document.body.append(host);
  const root = createRoot(host as never);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <TranscriptionSettingsBody />
        </MemoryRouter>,
      ),
    );
    const select = host.querySelector<HTMLSelectElement>('[aria-label="Transcription model"]')!;
    expect(select.value).toBe('model-whisper-base');
    expect(host.querySelector('[data-testid="transcription-model-origin"]')?.textContent).toContain('Local');
    // Only the explicit Disabled / Unconfigured placeholder + 3 transcription models (never gpt-4o generative or opaque default!)
    const optionTexts = [...select.querySelectorAll('option')].map((o) => o.textContent ?? '');
    expect(optionTexts[0]).toBe('Disabled / Unconfigured');
    expect(optionTexts.some((text) => text.includes('gpt-4o'))).toBe(false);
    expect(optionTexts.some((text) => text.includes('whisper-1'))).toBe(true);

    await act(async () => [...host.querySelectorAll('button')].find((x) => x.textContent?.includes('Download selected model'))!.click());
    await act(async () => [...host.querySelectorAll('dialog button')].find((x) => x.textContent === 'Cancel')!.click());
    expect(requests.some((x) => x.method === 'POST')).toBe(false);

    await act(async () => [...host.querySelectorAll('button')].find((x) => x.textContent?.includes('Download selected model'))!.click());
    await act(async () => [...host.querySelectorAll('dialog button')].find((x) => x.textContent?.includes('Download selected model'))!.click());
    expect(requests.find((x) => x.method === 'POST')?.body).toBe(JSON.stringify({ confirmDownload: true }));
    await act(async () => [...host.querySelectorAll('button')].find((x) => x.textContent?.includes('Cancel download'))!.click());
    expect(requests.some((x) => x.method === 'DELETE' && x.url.includes('/base/download'))).toBe(true);
  } finally {
    await act(async () => root.unmount());
    globalThis.fetch = previousFetch;
    await browser.happyDOM.close();
  }
});

it('uses a remote transcription catalog model without probing local Whisper and saves modelId + credentialId', async () => {
  writes.length = 0;
  savedSettings = {
    id: 'settings',
    transcriptionModelId: 'model-remote',
    transcriptionCredentialId: 'key-1',
    transcriptionLanguage: 'pt',
  };
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const previousFetch = globalThis.fetch;
  const requests: string[] = [];
  globalThis.fetch = (async (url) => {
    requests.push(String(url));
    return Response.json([]);
  }) as typeof fetch;

  const { createRoot } = await import('react-dom/client');
  const { TranscriptionSettingsBody } = await import('@/client/lilka/features/settings/TranscriptionSettings');
  const host = document.createElement('div');
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <TranscriptionSettingsBody />
        </MemoryRouter>,
      ),
    );
    expect(requests).toEqual([]);
    const modelSelect = host.querySelector<HTMLSelectElement>('[aria-label="Transcription model"]')!;
    expect(modelSelect.value).toBe('model-remote');
    const langInput = host.querySelector<HTMLInputElement>('[aria-label="Default transcription language"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')!.set!.call(langInput, 'en');
      langInput.dispatchEvent(new browser.Event('input', { bubbles: true }));
    });
    const saveBtn = [...host.querySelectorAll('button')].find((button) => /save transcription|salvar transcrição/i.test(button.textContent ?? ''))!;
    await act(async () => saveBtn.click());
    expect(writes.at(-1)).toEqual({
      id: 'settings',
      transcriptionModelId: 'model-remote',
      transcriptionCredentialId: 'key-1',
      transcriptionLanguage: 'en',
    });
  } finally {
    await act(async () => root.unmount());
    globalThis.fetch = previousFetch;
    await browser.happyDOM.close();
  }
});
