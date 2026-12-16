import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { executeWorkBrowserCommand } from '@/client/lilka/electron/work-browser-bridge';
import { listWorkBrowserAuditEntries, updateWorkBrowserProfileConfig } from '@/client/lilka/electron/work-browser-profile-store';
import { listWorkBrowserTabs, registerWorkBrowserTab } from '@/client/lilka/electron/work-browser-tab-registry';
import { clearWorkBrowserTelemetry, recordWorkBrowserConsoleMessage, recordWorkBrowserNetworkStart } from '@/client/lilka/electron/work-browser-telemetry';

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

describe('work-browser bridge extended commands, policy, and audit', () => {
  let baseDir: string;

  beforeEach(() => {
    baseDir = mkdtempSync(join(tmpdir(), 'lilka-wb-bridge-ext-'));
  });

  afterEach(() => {
    clearWorkBrowserTelemetry('proj-ext');
    rmSync(baseDir, { recursive: true, force: true });
  });

  it('returns captured network requests and console logs and writes sanitized audit entries', async () => {
    recordWorkBrowserNetworkStart('proj-ext', {
      id: 10,
      url: 'https://api.example.com/v1/profile',
      method: 'GET',
      resourceType: 'xhr',
      requestHeaders: { Authorization: 'Bearer super-secret-jwt-value' },
    });
    recordWorkBrowserConsoleMessage('proj-ext', {
      webContentsId: 101,
      level: 'error',
      message: 'Unhandled rejection on /v1/profile',
    });

    const host = { notifyRenderer: () => {}, recordAudit: true, profileBaseDir: baseDir };
    const netRes = await executeWorkBrowserCommand(host, {
      command: 'network_requests',
      projectId: 'proj-ext',
      urlPattern: 'api.example.com',
      includeAuthHeaders: false,
    });
    expect(netRes.ok).toBe(true);
    if (netRes.ok) {
      const data = netRes.data as { count: number; requests: Array<{ url: string; authHeaders?: unknown }> };
      expect(data.count).toBe(1);
      expect(data.requests[0]?.authHeaders).toBeUndefined();
    }

    const consoleRes = await executeWorkBrowserCommand(host, {
      command: 'console_logs',
      projectId: 'proj-ext',
      level: 'error',
    });
    expect(consoleRes.ok).toBe(true);
    if (consoleRes.ok) {
      const data = consoleRes.data as { count: number; logs: Array<{ message: string }> };
      expect(data.count).toBe(1);
      expect(data.logs[0]?.message).toContain('/v1/profile');
    }

    const audit = listWorkBrowserAuditEntries('proj-ext', 10, baseDir);
    expect(audit).toHaveLength(2);
    expect(JSON.stringify(audit)).not.toContain('super-secret-jwt-value');
  });

  it('enforces agentAccessPaused and blockedAgentDomains policy on commands', async () => {
    updateWorkBrowserProfileConfig('proj-ext', { blockedAgentDomains: ['secret.bank.com'] }, baseDir);
    const host = { notifyRenderer: () => {}, recordAudit: true, profileBaseDir: baseDir };

    const blocked = await executeWorkBrowserCommand(host, {
      command: 'session_fetch',
      projectId: 'proj-ext',
      url: 'https://api.secret.bank.com/transfer',
    });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.code).toBe('domain_blocked_by_policy');

    updateWorkBrowserProfileConfig('proj-ext', { agentAccessPaused: true }, baseDir);
    const paused = await executeWorkBrowserCommand(host, {
      command: 'list_tabs',
      projectId: 'proj-ext',
    });
    expect(paused.ok).toBe(false);
    if (!paused.ok) expect(paused.code).toBe('agent_access_paused');
  });

  it('notifies renderer on close_tab command', async () => {
    const events: Array<{ channel: string; payload: Record<string, unknown> }> = [];
    const result = await executeWorkBrowserCommand(
      { notifyRenderer: (channel, payload) => events.push({ channel, payload }) },
      { command: 'close_tab', projectId: 'proj-ext', tabId: 'tab-9' },
    );
    expect(result.ok).toBe(true);
    expect(events[0]).toEqual({
      channel: 'work-browser-agent-close-tab',
      payload: { projectId: 'proj-ext', tabId: 'tab-9' },
    });
  });
});
