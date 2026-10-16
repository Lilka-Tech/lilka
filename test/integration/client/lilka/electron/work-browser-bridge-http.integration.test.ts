import { afterEach, describe, expect, it } from 'bun:test';
import { executeWorkBrowserCommand, startWorkBrowserBridge, type StartedWorkBrowserBridge } from '@/client/lilka/electron/work-browser-bridge';
import { registerWorkBrowserTab } from '@/client/lilka/electron/work-browser-tab-registry';

describe('work-browser bridge HTTP (integration)', () => {
  let bridge: StartedWorkBrowserBridge | null = null;

  afterEach(() => {
    bridge?.close();
    bridge = null;
  });

  it('accepts authenticated POST /work-browser and returns JSON results', async () => {
    registerWorkBrowserTab({
      projectId: 'http-int',
      tabId: 'tab-http',
      webContentsId: 999990,
      url: 'https://example.com',
      title: 'Example',
      active: true,
    });

    const host = { notifyRenderer: () => {} };
    bridge = await startWorkBrowserBridge(host, '127.0.0.1');

    const response = await fetch(`http://${bridge.host}:${bridge.port}/work-browser`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-lilka-work-browser-token': bridge.token,
      },
      body: JSON.stringify({ command: 'list_tabs', projectId: 'http-int' }),
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as { ok: boolean; data?: { tabs: unknown[] } };
    expect(body.ok).toBe(true);
    expect(body.data?.tabs).toHaveLength(1);
  });

  it('rejects missing or invalid tokens', async () => {
    bridge = await startWorkBrowserBridge({ notifyRenderer: () => {} }, '127.0.0.1');
    const bad = await fetch(`http://${bridge.host}:${bridge.port}/work-browser`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-lilka-work-browser-token': 'wrong' },
      body: JSON.stringify({ command: 'list_tabs', projectId: 'p' }),
    });
    expect(bad.status).toBe(401);
  });

  it('matches direct executeWorkBrowserCommand semantics over HTTP', async () => {
    const events: string[] = [];
    const host = {
      notifyRenderer: (channel: string) => {
        events.push(channel);
      },
    };
    bridge = await startWorkBrowserBridge(host, '127.0.0.1');

    const direct = await executeWorkBrowserCommand(host, {
      command: 'open_tab',
      projectId: 'p-direct',
      url: 'https://lilka.ai',
      activate: true,
    });
    expect(direct.ok).toBe(true);
    expect(events).toContain('work-browser-agent-open-tab');

    const http = await fetch(`http://${bridge.host}:${bridge.port}/work-browser`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-lilka-work-browser-token': bridge.token,
      },
      body: JSON.stringify({ command: 'open_tab', projectId: 'p-http', url: 'https://lilka.ai', activate: false }),
    });
    expect(http.status).toBe(200);
    const parsed = (await http.json()) as { ok: boolean };
    expect(parsed.ok).toBe(true);
  });
});
