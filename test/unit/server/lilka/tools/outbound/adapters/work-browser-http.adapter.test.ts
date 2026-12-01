import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as bridgeConfig from '@/server/lilka/tools/domain/contracts/work-browser-bridge-config';
import { WorkBrowserHttpAdapter } from '@/server/lilka/tools/outbound/adapters/work-browser-http.adapter';

describe('WorkBrowserHttpAdapter', () => {
  let fixtureDir: string;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    fixtureDir = mkdtempSync(join(tmpdir(), 'lilka-browser-adapter-test-'));
    // Desktop may be running: never read its shared bridge config or contact it.
    spyOn(bridgeConfig, 'workBrowserBridgeConfigPath').mockReturnValue(join(fixtureDir, 'missing-bridge.json'));
  });

  afterEach(() => {
    mock.restore();
    globalThis.fetch = originalFetch;
    rmSync(fixtureDir, { recursive: true, force: true });
  });

  it('returns unavailable when bridge config is missing', () => {
    const adapter = new WorkBrowserHttpAdapter({
      get: () => undefined,
    } as never);
    expect(adapter.isAvailable()).toBe(false);
  });

  it('throws bridge_unavailable when posting without bridge config', async () => {
    const adapter = new WorkBrowserHttpAdapter({
      get: () => undefined,
    } as never);
    await expect(adapter.listTabs('project-a')).rejects.toMatchObject({
      message: expect.stringContaining('unavailable'),
      code: 'bridge_unavailable',
    });
  });

  it('throws bridge_unavailable when fetch fails', async () => {
    globalThis.fetch = mock(async () => {
      throw new Error('ECONNREFUSED');
    }) as typeof fetch;

    const adapter = new WorkBrowserHttpAdapter({
      get: (key: string) => {
        if (key === 'LILKA_WORK_BROWSER_PORT') return 4321;
        if (key === 'LILKA_WORK_BROWSER_TOKEN') return 'secret';
        return undefined;
      },
    } as never);

    await expect(adapter.listTabs('project-a')).rejects.toMatchObject({
      message: 'Work Browser bridge is unreachable',
      code: 'bridge_unavailable',
    });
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
    expect(init.headers).toMatchObject({
      'x-lilka-work-browser-token': 'secret',
    });
    expect(JSON.parse(String(init.body))).toEqual({
      command: 'list_tabs',
      projectId: 'project-a',
    });
  });
});
