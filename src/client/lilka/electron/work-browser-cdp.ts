import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import type { DownloadItem, Session, WebContents } from 'electron';

export type WorkBrowserDialogType = 'alert' | 'confirm' | 'prompt' | 'beforeunload';

export type PendingWorkBrowserDialog = {
  type: WorkBrowserDialogType;
  message: string;
  defaultPrompt?: string;
  url?: string;
  openedAt: string;
};

export type QueuedDialogAction = {
  action: 'accept' | 'dismiss';
  promptText?: string;
};

export type WorkBrowserDownloadRecord = {
  downloadId: string;
  projectId: string;
  url: string;
  filename: string;
  mimeType: string;
  savePath: string;
  bytesReceived: number;
  totalBytes: number;
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted';
  startedAt: string;
  completedAt?: string;
};

export type CdpEventListener = (method: string, params: Record<string, unknown>) => void;

type AttachedSessionState = {
  wc: WebContents;
  attached: boolean;
  domains: Set<string>;
  listeners: Set<CdpEventListener>;
  pendingDialog: PendingWorkBrowserDialog | null;
  queuedDialogAction: QueuedDialogAction | null;
  lastDetachReason?: string;
};

const MAX_DOWNLOAD_RECORDS = 100;
const sessionsByContentsId = new Map<number, AttachedSessionState>();
const downloadsByProject = new Map<string, WorkBrowserDownloadRecord[]>();
const observedDownloadSessions = new WeakSet<Session>();
const autoDownloadProjects = new Map<string, string>();

function hasDebuggerApi(wc: WebContents): boolean {
  const dbg = (wc as unknown as { debugger?: WebContents['debugger'] }).debugger;
  return Boolean(dbg && typeof dbg.attach === 'function' && typeof dbg.sendCommand === 'function');
}

function getOrCreateSessionState(wc: WebContents): AttachedSessionState {
  let state = sessionsByContentsId.get(wc.id);
  if (!state) {
    state = {
      wc,
      attached: false,
      domains: new Set(),
      listeners: new Set(),
      pendingDialog: null,
      queuedDialogAction: null,
    };
    sessionsByContentsId.set(wc.id, state);
    if (typeof wc.once === 'function') {
      wc.once('destroyed', () => {
        sessionsByContentsId.delete(wc.id);
      });
    }
  }
  return state;
}

function isContentsDestroyed(wc: WebContents): boolean {
  return typeof wc.isDestroyed === 'function' && wc.isDestroyed();
}

export function isCdpAttached(wc: WebContents): boolean {
  if (!hasDebuggerApi(wc) || isContentsDestroyed(wc)) return false;
  const state = sessionsByContentsId.get(wc.id);
  return Boolean(state?.attached && (typeof wc.debugger.isAttached !== 'function' || wc.debugger.isAttached()));
}

export function getCdpStatus(wc: WebContents): { attached: boolean; lastDetachReason?: string; pendingDialog: PendingWorkBrowserDialog | null } {
  const state = sessionsByContentsId.get(wc.id);
  return {
    attached: isCdpAttached(wc),
    ...(state?.lastDetachReason ? { lastDetachReason: state.lastDetachReason } : {}),
    pendingDialog: state?.pendingDialog ?? null,
  };
}

export async function ensureCdpAttached(wc: WebContents): Promise<boolean> {
  if (isContentsDestroyed(wc) || !hasDebuggerApi(wc)) return false;
  const state = getOrCreateSessionState(wc);

  const alreadyAttached = typeof wc.debugger.isAttached === 'function' ? wc.debugger.isAttached() : state.attached;
  if (alreadyAttached && state.attached) return true;

  try {
    if (!alreadyAttached) {
      wc.debugger.attach('1.3');
    }
    if (!state.attached) {
      state.attached = true;
      state.lastDetachReason = undefined;
      if (typeof wc.debugger.on === 'function') {
        wc.debugger.on('detach', (_event, reason) => {
          state.attached = false;
          state.domains.clear();
          state.pendingDialog = null;
          state.lastDetachReason = typeof reason === 'string' ? reason : 'detached';
        });
        wc.debugger.on('message', (_event, method, params) => {
          const payload = (params && typeof params === 'object' ? params : {}) as Record<string, unknown>;
          if (method === 'Page.javascriptDialogOpening') {
            handleDialogOpeningEvent(wc, state, payload);
          } else if (method === 'Page.javascriptDialogClosed') {
            state.pendingDialog = null;
          }
          for (const listener of [...state.listeners]) {
            try {
              listener(method, payload);
            } catch {
              /* isolate listener errors */
            }
          }
        });
      }
    }
    return true;
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    if (text.includes('Already attached')) {
      state.attached = true;
      return true;
    }
    state.attached = false;
    state.lastDetachReason = text;
    return false;
  }
}

function handleDialogOpeningEvent(wc: WebContents, state: AttachedSessionState, payload: Record<string, unknown>): void {
  const type = payload.type === 'alert' || payload.type === 'confirm' || payload.type === 'prompt' || payload.type === 'beforeunload' ? payload.type : 'alert';
  state.pendingDialog = {
    type,
    message: typeof payload.message === 'string' ? payload.message : '',
    ...(typeof payload.defaultPrompt === 'string' ? { defaultPrompt: payload.defaultPrompt } : {}),
    ...(typeof payload.url === 'string' ? { url: payload.url } : {}),
    openedAt: new Date().toISOString(),
  };

  if (state.queuedDialogAction) {
    const queued = state.queuedDialogAction;
    state.queuedDialogAction = null;
    void wc.debugger
      .sendCommand('Page.handleJavaScriptDialog', {
        accept: queued.action === 'accept',
        ...(queued.promptText !== undefined ? { promptText: queued.promptText } : {}),
      })
      .then(() => {
        state.pendingDialog = null;
      })
      .catch(() => undefined);
  }
}

export async function ensureCdpDomain(wc: WebContents, domain: 'Accessibility' | 'DOM' | 'Page' | 'Runtime' | 'Network'): Promise<boolean> {
  const ok = await ensureCdpAttached(wc);
  if (!ok) return false;
  const state = getOrCreateSessionState(wc);
  if (state.domains.has(domain)) return true;
  try {
    await wc.debugger.sendCommand(`${domain}.enable`, {});
    state.domains.add(domain);
    return true;
  } catch {
    return false;
  }
}

export async function sendCdpCommand<T = Record<string, unknown>>(wc: WebContents, method: string, params: Record<string, unknown> = {}): Promise<T> {
  const attached = await ensureCdpAttached(wc);
  if (!attached) {
    const reason = sessionsByContentsId.get(wc.id)?.lastDetachReason;
    throw Object.assign(new Error(`CDP unavailable${reason ? ` (${reason})` : ''}`), { code: 'cdp_unavailable' });
  }
  return (await wc.debugger.sendCommand(method, params)) as T;
}

export function subscribeCdpEvents(wc: WebContents, listener: CdpEventListener): () => void {
  const state = getOrCreateSessionState(wc);
  state.listeners.add(listener);
  return () => {
    state.listeners.delete(listener);
  };
}

export function getPendingDialog(wc: WebContents): PendingWorkBrowserDialog | null {
  return sessionsByContentsId.get(wc.id)?.pendingDialog ?? null;
}

export async function handleWorkBrowserDialog(
  wc: WebContents,
  options: { action: 'accept' | 'dismiss'; promptText?: string; next?: boolean },
): Promise<{ handled: boolean; queued: boolean; dialog: PendingWorkBrowserDialog | null }> {
  await ensureCdpDomain(wc, 'Page');
  const state = getOrCreateSessionState(wc);
  const current = state.pendingDialog;
  if (options.next && !current) {
    state.queuedDialogAction = { action: options.action, promptText: options.promptText };
    return { handled: false, queued: true, dialog: null };
  }
  if (!current) {
    return { handled: false, queued: false, dialog: null };
  }
  await sendCdpCommand(wc, 'Page.handleJavaScriptDialog', {
    accept: options.action === 'accept',
    ...(options.promptText !== undefined ? { promptText: options.promptText } : {}),
  });
  state.pendingDialog = null;
  return { handled: true, queued: false, dialog: current };
}

export function setProjectDownloadDirectory(projectId: string, dirPath: string): void {
  autoDownloadProjects.set(projectId, dirPath);
}

export function attachWorkBrowserDownloadObserver(targetSession: Session, projectId: string): void {
  if (observedDownloadSessions.has(targetSession)) return;
  if (typeof targetSession.on !== 'function') return;
  observedDownloadSessions.add(targetSession);

  targetSession.on('will-download', (_event, item: DownloadItem) => {
    const downloadId = randomUUID();
    const rawName = typeof item.getFilename === 'function' ? item.getFilename() : `download-${downloadId.slice(0, 8)}`;
    const safeName = basename(rawName || `download-${downloadId.slice(0, 8)}`).replace(/[^a-zA-Z0-9._-]/g, '_') || 'download';
    const baseDir = autoDownloadProjects.get(projectId) ?? join(tmpdir(), 'lilka-work-browser-downloads', projectId.replace(/[^a-zA-Z0-9_-]/g, '_'));
    let savePath = typeof item.getSavePath === 'function' ? item.getSavePath() : '';
    if (!savePath) {
      try {
        mkdirSync(baseDir, { recursive: true, mode: 0o700 });
        savePath = join(baseDir, `${Date.now()}-${safeName}`);
        if (typeof item.setSavePath === 'function') item.setSavePath(savePath);
      } catch {
        /* fallback to default browser download path */
      }
    }

    const record: WorkBrowserDownloadRecord = {
      downloadId,
      projectId,
      url: typeof item.getURL === 'function' ? item.getURL() : '',
      filename: rawName,
      mimeType: typeof item.getMimeType === 'function' ? item.getMimeType() : 'application/octet-stream',
      savePath,
      bytesReceived: typeof item.getReceivedBytes === 'function' ? item.getReceivedBytes() : 0,
      totalBytes: typeof item.getTotalBytes === 'function' ? item.getTotalBytes() : 0,
      state: 'progressing',
      startedAt: new Date().toISOString(),
    };

    const list = downloadsByProject.get(projectId) ?? [];
    list.unshift(record);
    if (list.length > MAX_DOWNLOAD_RECORDS) list.length = MAX_DOWNLOAD_RECORDS;
    downloadsByProject.set(projectId, list);

    if (typeof item.on === 'function') {
      item.on('updated', () => {
        record.bytesReceived = item.getReceivedBytes();
        record.totalBytes = item.getTotalBytes();
        if (item.getSavePath()) record.savePath = item.getSavePath();
      });
    }
    if (typeof item.once === 'function') {
      item.once('done', (_doneEvent, state) => {
        record.bytesReceived = item.getReceivedBytes();
        record.totalBytes = item.getTotalBytes();
        if (item.getSavePath()) record.savePath = item.getSavePath();
        record.state = state === 'completed' || state === 'cancelled' || state === 'interrupted' ? state : 'completed';
        record.completedAt = new Date().toISOString();
      });
    }
  });
}

export function listWorkBrowserDownloads(projectId: string, limit = 25): WorkBrowserDownloadRecord[] {
  const list = downloadsByProject.get(projectId) ?? [];
  return list.slice(0, Math.max(1, Math.min(limit, MAX_DOWNLOAD_RECORDS))).map((entry) => ({ ...entry }));
}

export function clearWorkBrowserDownloads(projectId: string): void {
  downloadsByProject.delete(projectId);
}

export function detachCdpForTests(webContentsId: number): void {
  sessionsByContentsId.delete(webContentsId);
}
