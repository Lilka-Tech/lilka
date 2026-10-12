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
    ]);
  });
});
