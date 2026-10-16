import { describe, expect, it } from 'bun:test';
import { executeWorkBrowserCommand } from '@/client/lilka/electron/work-browser-bridge';
import { listWorkBrowserTabs, registerWorkBrowserTab } from '@/client/lilka/electron/work-browser-tab-registry';

describe('work-browser bridge', () => {
  it('lists registered tabs for a project', async () => {
    registerWorkBrowserTab({
      projectId: 'p-test',
      tabId: 'tab-1',
      webContentsId: 999999,
      url: 'https://example.com',
      title: 'Example',
      active: true,
    });

    const result = await executeWorkBrowserCommand({ notifyRenderer: () => {} }, { command: 'list_tabs', projectId: 'p-test' });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toEqual({
        tabs: [{ tabId: 'tab-1', url: 'https://example.com', title: 'Example', active: true }],
      });
    }
    expect(listWorkBrowserTabs('p-test')).toHaveLength(1);
  });

  it('requires confirm for sensitive WebMCP tools', async () => {
    registerWorkBrowserTab({
      projectId: 'p-wmcp',
      tabId: 'tab-1',
      webContentsId: 999998,
      url: 'https://shop.example/checkout',
      title: 'Checkout',
      active: true,
    });
    const result = await executeWorkBrowserCommand(
      { notifyRenderer: () => {} },
      { command: 'call_page_tool', projectId: 'p-wmcp', name: 'checkout', arguments: { total: 10 } },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('webmcp_confirm_required');
  });

  it('accepts open_tab by notifying the renderer host', async () => {
    const events: Array<{ channel: string; payload: Record<string, unknown> }> = [];
    const result = await executeWorkBrowserCommand(
      {
        notifyRenderer: (channel, payload) => events.push({ channel, payload }),
      },
      { command: 'open_tab', projectId: 'p-test', url: 'https://lilka.ai', activate: true },
    );
    expect(result.ok).toBe(true);
    expect(events).toEqual([
      {
        channel: 'work-browser-agent-open-tab',
        payload: { projectId: 'p-test', url: 'https://lilka.ai', activate: true },
      },
      {
        channel: 'work-browser-agent-activity',
        payload: { projectId: 'p-test', command: 'open_tab', tabId: undefined },
      },
    ]);
  });

  it('does not emit agent activity when the command fails', async () => {
    const events: Array<{ channel: string; payload: Record<string, unknown> }> = [];
    const result = await executeWorkBrowserCommand(
      { notifyRenderer: (channel, payload) => events.push({ channel, payload }) },
      { command: 'navigate', projectId: 'p-missing', url: 'https://example.com' },
    );
    expect(result.ok).toBe(false);
    expect(events).toEqual([]);
  });
});
