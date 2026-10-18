import { afterEach, describe, expect, it, mock } from 'bun:test';
import type { Session, WebContents } from 'electron';
import { rememberWorkBrowserSession } from '@/client/lilka/electron/work-browser-session';

mock.module('electron', () => ({ ipcMain: { handle: mock(() => {}) }, app: { commandLine: { appendSwitch: mock(() => {}) } } }));
const { applyWorkBrowserWebMcpToGuest, isWorkBrowserWebMcpEnabled } = await import('@/client/lilka/electron/work-browser-webmcp');

describe('work-browser WebMCP flags', () => {
  const previous = process.env.LILKA_WORK_BROWSER_WEBMCP;

  afterEach(() => {
    if (previous === undefined) delete process.env.LILKA_WORK_BROWSER_WEBMCP;
    else process.env.LILKA_WORK_BROWSER_WEBMCP = previous;
  });

  it('is disabled unless LILKA_WORK_BROWSER_WEBMCP=1', () => {
    delete process.env.LILKA_WORK_BROWSER_WEBMCP;
    expect(isWorkBrowserWebMcpEnabled()).toBe(false);
    process.env.LILKA_WORK_BROWSER_WEBMCP = '1';
    expect(isWorkBrowserWebMcpEnabled()).toBe(true);
  });
  it('enables the guest marker for a tracked Electron session without a partition property', async () => {
    process.env.LILKA_WORK_BROWSER_WEBMCP = '1';
    const session = {} as Session;
    rememberWorkBrowserSession(session, 'persist:lilka-project-browser:project-a');
    const executeJavaScript = mock(async () => undefined);
    const on = mock((_event: string, _handler: () => void) => undefined);
    applyWorkBrowserWebMcpToGuest({
      session,
      on,
      executeJavaScript,
      isDestroyed: () => false,
    } as unknown as WebContents);
    expect(on).toHaveBeenCalledTimes(1);
    on.mock.calls[0][1]();
    expect(executeJavaScript).toHaveBeenCalledWith('window.__lilkaWorkBrowserWebMcp=1', true);
  });
});
