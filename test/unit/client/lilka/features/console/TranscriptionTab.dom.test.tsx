import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

const writes: any[] = [];
let savedSettings: any = { id: 'settings', transcriptionBackend: 'whisper-local', transcriptionWhisperModel: 'base', transcriptionLanguage: null };
const providers = [
  { id: 'provider-1', name: 'Transcription API', baseUrl: 'https://audio.example/v1', credentials: [{ id: 'key-1', name: 'Work key', configured: true }] },
];
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({ userSettingsRouter: { queryUserSettings: { invalidate: async () => {} } } }),
    providerRouter: { queryProviders: { useQuery: () => ({ data: providers, isLoading: false, isError: false }) } },
    userSettingsRouter: {
      queryUserSettings: { useQuery: () => ({ data: savedSettings }) },
      updateUserSettings: { useMutation: () => ({ mutate: (input: unknown) => writes.push(input), isPending: false }) },
    },
  },
}));
it('model is visible without profile-language flag; explicit consent and cancel use dedicated API', async () => {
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
    requests.push({ url: value, method: options?.method || 'GET', body: options?.body });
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
      { model: 'base', available: false, downloading, source: 'https://official.invalid/base.pt', receivedBytes: 10, totalBytes: 100, error: null },
    ]);
  }) as typeof fetch;
  const { createRoot } = await import('react-dom/client');
  const { TranscriptionTab } = await import('@/client/lilka/features/console/views/SettingsView/tabs/TranscriptionTab');
  const host = browser.document.createElement('div');
  browser.document.body.append(host);
  const root = createRoot(host as never);
  try {
    await act(async () => root.render(<TranscriptionTab />));
    expect(host.querySelector<HTMLSelectElement>('[aria-label="Local Whisper model"]')?.value).toBe('base');
    expect(host.querySelector('[aria-label="Local Whisper model"]')?.querySelectorAll('option').length).toBe(7);
    const select = host.querySelector<HTMLSelectElement>('[aria-label="Local Whisper model"]')!;
    await act(async () => {
      select.value = 'tiny';
      select.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    expect(writes).toEqual([{ id: 'settings', transcriptionWhisperModel: 'tiny' }]);
    await act(async () => [...host.querySelectorAll('button')].find((x) => x.textContent === 'Download selected model')!.click());
    await act(async () => [...host.querySelectorAll('dialog button')].find((x) => x.textContent === 'Cancel')!.click());
    expect(requests.some((x) => x.method === 'POST')).toBe(false);
    await act(async () => [...host.querySelectorAll('button')].find((x) => x.textContent === 'Download selected model')!.click());
    await act(async () => [...host.querySelectorAll('dialog button')].find((x) => x.textContent === 'Download selected model')!.click());
    expect(requests.find((x) => x.method === 'POST')?.body).toBe(JSON.stringify({ confirmDownload: true }));
    await act(async () => [...host.querySelectorAll('button')].find((x) => x.textContent === 'Cancel download')!.click());
    expect(requests.some((x) => x.method === 'DELETE' && x.url.includes('/base/download'))).toBe(true);
  } finally {
    await act(async () => root.unmount());
    globalThis.fetch = previousFetch;
    await browser.happyDOM.close();
  }
});

it('uses a configured provider without probing or downloading local Whisper, and saves the selected model/key together', async () => {
  writes.length = 0;
  savedSettings = {
    ...savedSettings,
    transcriptionBackend: 'openai-compatible',
    transcriptionProviderId: 'provider-1',
    transcriptionModel: 'speech-model',
    transcriptionCredentialId: 'key-1',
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
  const { TranscriptionTab } = await import('@/client/lilka/features/console/views/SettingsView/tabs/TranscriptionTab');
  const host = document.createElement('div');
  const root = createRoot(host);
  try {
    await act(async () => root.render(<TranscriptionTab />));
    expect(requests).toEqual([]);
    expect(host.querySelector('[aria-label="Local Whisper model"]')).toBeNull();
    expect(host.querySelector<HTMLSelectElement>('[aria-label="Provider key"]')?.value).toBe('key-1');
    expect(host.querySelector<HTMLInputElement>('[aria-label="Transcription model"]')?.value).toBe('speech-model');
    await act(async () => [...host.querySelectorAll('button')].find((button) => button.textContent === 'Save transcription configuration')!.click());
    expect(writes.at(-1)).toEqual({
      id: 'settings',
      transcriptionBackend: 'openai-compatible',
      transcriptionProviderId: 'provider-1',
      transcriptionModel: 'speech-model',
      transcriptionCredentialId: 'key-1',
    });
    const provider = host.querySelector<HTMLSelectElement>('[aria-label="Transcription provider"]')!;
    await act(async () => {
      provider.value = '';
      provider.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    const save = [...host.querySelectorAll('button')].find((button) => button.textContent === 'Save transcription configuration')!;
    expect(save.disabled).toBe(true);
  } finally {
    await act(async () => root.unmount());
    globalThis.fetch = previousFetch;
    await browser.happyDOM.close();
  }
});
