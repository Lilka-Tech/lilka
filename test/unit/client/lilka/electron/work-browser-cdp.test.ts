import { afterEach, describe, expect, it } from 'bun:test';
import { EventEmitter } from 'node:events';
import {
  attachWorkBrowserDownloadObserver,
  clearWorkBrowserDownloads,
  detachCdpForTests,
  ensureCdpAttached,
  ensureCdpDomain,
  getCdpStatus,
  getPendingDialog,
  handleWorkBrowserDialog,
  listWorkBrowserDownloads,
} from '@/client/lilka/electron/work-browser-cdp';

function makeMockWebContents(id: number) {
  const dbg = new EventEmitter() as EventEmitter & {
    attach: (version: string) => void;
    isAttached: () => boolean;
    sendCommand: (method: string, params?: Record<string, unknown>) => Promise<unknown>;
  };
  let attached = false;
  const commands: Array<{ method: string; params: Record<string, unknown> }> = [];
  dbg.attach = () => {
    attached = true;
  };
  dbg.isAttached = () => attached;
  dbg.sendCommand = async (method: string, params: Record<string, unknown> = {}) => {
    commands.push({ method, params });
    return {};
  };

  const wc = new EventEmitter() as EventEmitter & {
    id: number;
    debugger: typeof dbg;
    isDestroyed: () => boolean;
  };
  wc.id = id;
  wc.debugger = dbg;
  wc.isDestroyed = () => false;

  return {
    wc: wc as never,
    dbg,
    commands,
    triggerDetach: (reason: string) => {
      attached = false;
      dbg.emit('detach', {}, reason);
    },
  };
}

describe('work-browser CDP manager', () => {
  afterEach(() => {
    detachCdpForTests(701);
    detachCdpForTests(702);
    clearWorkBrowserDownloads('proj-dl');
  });

  it('attaches lazily, enables domains once, and handles DevTools detach gracefully', async () => {
    const mock = makeMockWebContents(701);
    expect(await ensureCdpAttached(mock.wc)).toBe(true);
    expect(await ensureCdpDomain(mock.wc, 'Page')).toBe(true);
    expect(await ensureCdpDomain(mock.wc, 'Page')).toBe(true);
    expect(mock.commands.filter((c) => c.method === 'Page.enable')).toHaveLength(1);

    mock.triggerDetach('replaced_with_devtools');
    const status = getCdpStatus(mock.wc);
    expect(status.attached).toBe(false);
    expect(status.lastDetachReason).toBe('replaced_with_devtools');

    // Re-attaching after DevTools closes re-enables domains cleanly.
    expect(await ensureCdpDomain(mock.wc, 'Page')).toBe(true);
    expect(mock.commands.filter((c) => c.method === 'Page.enable')).toHaveLength(2);
  });

  it('tracks open JS dialogs, resolves them, and supports queued auto-handling', async () => {
    const mock = makeMockWebContents(702);
    await ensureCdpDomain(mock.wc, 'Page');

    mock.dbg.emit('message', {}, 'Page.javascriptDialogOpening', {
      type: 'confirm',
      message: 'Delete invoice?',
      url: 'https://app.example.com',
    });
    expect(getPendingDialog(mock.wc)).toMatchObject({ type: 'confirm', message: 'Delete invoice?' });

    const handled = await handleWorkBrowserDialog(mock.wc, { action: 'accept' });
    expect(handled.handled).toBe(true);
    expect(getPendingDialog(mock.wc)).toBeNull();
    expect(mock.commands.at(-1)).toEqual({
      method: 'Page.handleJavaScriptDialog',
      params: { accept: true },
    });

    // Queue next dialog handler before dialog opens
    const queued = await handleWorkBrowserDialog(mock.wc, { action: 'accept', promptText: 'OTP-123', next: true });
    expect(queued.queued).toBe(true);
    mock.dbg.emit('message', {}, 'Page.javascriptDialogOpening', {
      type: 'prompt',
      message: 'Enter code',
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(mock.commands.at(-1)).toEqual({
      method: 'Page.handleJavaScriptDialog',
      params: { accept: true, promptText: 'OTP-123' },
    });
  });

  it('records session downloads with progress and completion state', () => {
    const session = new EventEmitter();
    attachWorkBrowserDownloadObserver(session as never, 'proj-dl');

    const item = new EventEmitter() as EventEmitter & {
      getFilename: () => string;
      getURL: () => string;
      getMimeType: () => string;
      getSavePath: () => string;
      setSavePath: (p: string) => void;
      getReceivedBytes: () => number;
      getTotalBytes: () => number;
    };
    let saved = '/tmp/export.csv';
    let received = 512;
    item.getFilename = () => 'export.csv';
    item.getURL = () => 'https://app.example.com/export.csv';
    item.getMimeType = () => 'text/csv';
    item.getSavePath = () => saved;
    item.setSavePath = (p) => {
      saved = p;
    };
    item.getReceivedBytes = () => received;
    item.getTotalBytes = () => 1024;

    session.emit('will-download', {}, item);
    expect(listWorkBrowserDownloads('proj-dl')).toHaveLength(1);
    expect(listWorkBrowserDownloads('proj-dl')[0]).toMatchObject({
      filename: 'export.csv',
      state: 'progressing',
      bytesReceived: 512,
    });

    received = 1024;
    item.emit('done', {}, 'completed');
    expect(listWorkBrowserDownloads('proj-dl')[0]).toMatchObject({
      filename: 'export.csv',
      state: 'completed',
      bytesReceived: 1024,
    });
  });
});
