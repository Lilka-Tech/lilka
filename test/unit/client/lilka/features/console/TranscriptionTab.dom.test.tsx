import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
const writes: unknown[] = [];
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({ userSettingsRouter: { queryUserSettings: { invalidate: async () => {} } } }),
    userSettingsRouter: {
      queryUserSettings: { useQuery: () => ({ data: { id: 'settings', transcriptionWhisperModel: 'base', transcriptionLanguage: null } }) },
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
    expect(host.querySelector('select')?.value).toBe('base');
    expect(host.querySelectorAll('option').length).toBe(7);
    const select = host.querySelector('select')!;
    await act(async () => {
      select.value = 'tiny';
      select.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    expect(writes).toEqual([{ id: 'settings', transcriptionWhisperModel: 'tiny' }]);
    browser.confirm = () => false;
    await act(async () => [...host.querySelectorAll('button')].find((x) => x.textContent === 'Download selected model')!.click());
    expect(requests.some((x) => x.method === 'POST')).toBe(false);
    browser.confirm = () => true;
    await act(async () => [...host.querySelectorAll('button')].find((x) => x.textContent === 'Download selected model')!.click());
    expect(requests.find((x) => x.method === 'POST')?.body).toBe(JSON.stringify({ confirmDownload: true }));
    await act(async () => [...host.querySelectorAll('button')].find((x) => x.textContent === 'Cancel download')!.click());
    expect(requests.some((x) => x.method === 'DELETE' && x.url.includes('/base/download'))).toBe(true);
  } finally {
    await act(async () => root.unmount());
    globalThis.fetch = previousFetch;
    await browser.happyDOM.close();
  }
});
