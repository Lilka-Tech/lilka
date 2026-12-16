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

  it('forwards session, auth, network, evaluation, and profile deletion commands with projectId scope', async () => {
    const sentPayloads: Array<Record<string, unknown>> = [];
    globalThis.fetch = mock(async (_url: unknown, init: RequestInit) => {
      sentPayloads.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return { ok: true, json: async () => ({ ok: true, data: { ok: true } }) };
    }) as typeof fetch;

    const adapter = new WorkBrowserHttpAdapter({
      get: (key: string) => {
        if (key === 'LILKA_WORK_BROWSER_PORT') return 4321;
        if (key === 'LILKA_WORK_BROWSER_TOKEN') return 'secret';
        return undefined;
      },
    } as never);

    await adapter.getCookies('proj-1', { domain: 'github.com', includeHttpOnly: true });
    await adapter.extractAuthTokens('proj-1', { domain: 'github.com', includeValues: true });
    await adapter.sessionFetch('proj-1', 'https://api.github.com/user', { method: 'GET' });
    await adapter.networkRequests('proj-1', { urlPattern: '/api/' });
    await adapter.evaluate('proj-1', 'document.title');
    await adapter.deleteProfile('proj-1');

    expect(sentPayloads.map((p) => p.command)).toEqual([
      'get_cookies',
      'extract_auth_tokens',
      'session_fetch',
      'network_requests',
      'evaluate',
      'delete_profile',
    ]);
    expect(sentPayloads.every((p) => p.projectId === 'proj-1')).toBe(true);
  });

  it('supports extended reading, emulation, network capture, and long-poll handoff commands', async () => {
    const sentPayloads: Array<Record<string, unknown>> = [];
    let pollCalls = 0;
    globalThis.fetch = mock(async (_url: unknown, init: RequestInit) => {
      const payload = JSON.parse(String(init.body)) as Record<string, unknown>;
      sentPayloads.push(payload);
      if (payload.command === 'start_collab') {
        return { ok: true, json: async () => ({ ok: true, data: { collabId: 'col-1', tabId: 'tab-1', status: 'waiting' } }) };
      }
      if (payload.command === 'poll_collab') {
        pollCalls += 1;
        return {
          ok: true,
          json: async () => ({
            ok: true,
            data: pollCalls === 1 ? { collabId: 'col-1', status: 'waiting' } : { collabId: 'col-1', status: 'resumed', url: 'https://app.test/home' },
          }),
        };
      }
      return { ok: true, json: async () => ({ ok: true, data: { ok: true } }) };
    }) as typeof fetch;

    const adapter = new WorkBrowserHttpAdapter({
      get: (key: string) => {
        if (key === 'LILKA_WORK_BROWSER_PORT') return 4321;
        if (key === 'LILKA_WORK_BROWSER_TOKEN') return 'secret';
        return undefined;
      },
    } as never);

    await adapter.getHtml('proj-2', { format: 'markdown', selector: 'main' });
    await adapter.emulate('proj-2', { preset: 'mobile_iphone', colorScheme: 'dark' });
    await adapter.networkCapture('proj-2', { action: 'start', urlPattern: '/api/' });
    const handoffRes = await adapter.handoff('proj-2', { message: 'Sign in', timeoutMs: 10_000 });

    expect(handoffRes.status).toBe('resumed');
    expect(sentPayloads.map((p) => p.command)).toEqual(['get_html', 'emulate', 'network_capture', 'start_collab', 'poll_collab', 'poll_collab']);
  });
});
