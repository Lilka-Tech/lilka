import { describe, expect, it } from 'bun:test';
import { WorkBrowserExecuteRunnerService } from '@/server/lilka/tools/application/services/work-browser-execute-runner.service';
import type { WorkBrowserPort } from '@/server/lilka/tools/domain/contracts/work-browser.port';

const TINY_PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

describe('WorkBrowserExecuteRunnerService', () => {
  it('runs Playwright-style page + Lilka session APIs, persists state, and preserves multimodal screenshots', async () => {
    let savedState: Record<string, unknown> = { visits: 1 };
    const calls: string[] = [];

    const mockPort = {
      isAvailable: () => true,
      getTabState: async () => ({ tabId: 'tab-main', state: { ...savedState } }),
      setTabState: async (_p: string, next: Record<string, unknown>) => {
        savedState = next;
        return { tabId: 'tab-main', state: savedState };
      },
      navigate: async (_p: string, url: string) => {
        calls.push(`navigate:${url}`);
        return { url, title: 'App', tabId: 'tab-main' };
      },
      snapshot: async () => {
        calls.push('snapshot');
        return { tree: '- button "Save" [ref=e1]', url: 'https://app.test', title: 'App', refs: ['s12345678-e1'] };
      },
      click: async (_p: string, opts: unknown) => {
        calls.push(`click:${JSON.stringify(opts)}`);
        return { clicked: 'e1' };
      },
      getCookies: async () => {
        calls.push('get_cookies');
        return { count: 1, cookies: [{ name: 'sid', value: 'abc', httpOnly: true }] };
      },
      extractAuthTokens: async () => {
        calls.push('extract_auth_tokens');
        return { count: 1, tokens: [{ format: 'jwt', isExpired: false }] };
      },
      sessionFetch: async (_p: string, url: string) => {
        calls.push(`session_fetch:${url}`);
        return { status: 200, ok: true, json: { user: 'caleul' } };
      },
      screenshot: async () => {
        calls.push('screenshot');
        return { screenshotId: 'shot-1', mimeType: 'image/png', dataUrl: `data:image/png;base64,${TINY_PNG_B64}` };
      },
      pageEvents: async () => ({ tabId: 'tab-main', url: 'https://app.test', urlChanged: true, consoleErrorCount: 0, failedRequestCount: 0 }),
    } as unknown as WorkBrowserPort;

    const runner = new WorkBrowserExecuteRunnerService(mockPort);
    const out = await runner.run({
      projectId: 'proj-1',
      code: `
        await page.goto('https://app.test');
        const snap = await snapshot({ interactive: true });
        await ref('e1').click();
        const ck = await cookies.get({ domain: 'app.test' });
        const tokens = await auth.extractTokens();
        const api = await session.fetch('https://api.app.test/me');
        state.visits = Number(state.visits || 0) + 1;
        console.log('visited', state.visits);
        return {
          title: snap.title,
          cookieCount: ck.count,
          tokenCount: tokens.count,
          user: api.json.user,
          shot: await page.screenshot({ fullPage: true }),
        };
      `,
    });

    expect(out.tabId).toBe('tab-main');
    expect(out.result).toMatchObject({
      title: 'App',
      cookieCount: 1,
      tokenCount: 1,
      user: 'caleul',
      shot: { screenshotId: 'shot-1', imageIndex: 0 },
    });
    expect(out.__lilkaMedia).toEqual([{ mimeType: 'image/png', data: TINY_PNG_B64 }]);
    expect(out.logs).toEqual([{ level: 'log', text: 'visited 2' }]);
    expect(savedState).toEqual({ visits: 2 });
    expect(calls).toContain('navigate:https://app.test');
    expect(calls).toContain('get_cookies');
    expect(calls).toContain('extract_auth_tokens');
    expect(calls).toContain('session_fetch:https://api.app.test/me');
  });
});
