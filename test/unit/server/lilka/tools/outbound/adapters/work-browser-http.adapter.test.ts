import { afterEach, describe, expect, it, mock } from 'bun:test';
import { WorkBrowserHttpAdapter } from '@/server/lilka/tools/outbound/adapters/work-browser-http.adapter';

describe('WorkBrowserHttpAdapter', () => {
  afterEach(() => {
    mock.restore();
  });

  it('returns unavailable when bridge config is missing', () => {
    const adapter = new WorkBrowserHttpAdapter({ get: () => undefined } as never);
    expect(adapter.isAvailable()).toBe(false);
  });

  it('posts commands to the loopback bridge when configured via env', async () => {
    const fetchMock = mock(async () => ({
      ok: true,
      json: async () => ({ ok: true, data: { tabs: [] } }),
    }));
    globalThis.fetch = fetchMock as typeof fetch;

    const adapter = new WorkBrowserHttpAdapter({
      get: (key: string) => {
        if (key === 'LILKA_WORK_BROWSER_PORT') return 4321;
        if (key === 'LILKA_WORK_BROWSER_TOKEN') return 'secret';
        if (key === 'LILKA_WORK_BROWSER_HOST') return '127.0.0.1';
        return undefined;
      },
    } as never);

    expect(adapter.isAvailable()).toBe(true);
    await adapter.listTabs('project-a');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.headers).toMatchObject({ 'x-lilka-work-browser-token': 'secret' });
    expect(JSON.parse(String(init.body))).toEqual({ command: 'list_tabs', projectId: 'project-a' });
  });
});
