import { randomUUID } from 'node:crypto';
import type { WebContents } from 'electron';
import type { WorkBrowserHost } from './work-browser-bridge.types';
import { closeHeadlessWorkBrowser, isHeadlessWorkBrowserTab } from './work-browser-headless';
import { listWorkBrowserTabs, resolveWorkBrowserWebContents } from './work-browser-tab-registry';

export type WorkBrowserCollabMode = 'handoff' | 'demonstrate';
export type WorkBrowserCollabStatus = 'waiting' | 'resumed' | 'completed' | 'cancelled' | 'timeout';

export type DemonstratedStep = {
  type: 'navigate' | 'click' | 'input' | 'select' | 'key';
  timestamp: string;
  url?: string;
  selector?: string;
  role?: string;
  name?: string;
  text?: string;
  value?: string;
  redacted?: boolean;
  key?: string;
  modifiers?: string[];
  x?: number;
  y?: number;
};

export type PublicCollabState = {
  collabId: string;
  projectId: string;
  tabId: string;
  mode: WorkBrowserCollabMode;
  message: string;
  status: WorkBrowserCollabStatus;
  startedAt: string;
  timeoutMs: number;
  stepCount: number;
};

type InternalCollabSession = {
  collabId: string;
  projectId: string;
  tabId: string;
  mode: WorkBrowserCollabMode;
  message: string;
  status: WorkBrowserCollabStatus;
  startedAt: string;
  timeoutMs: number;
  host: WorkBrowserHost;
  steps: DemonstratedStep[];
  finalUrl?: string;
  finalTitle?: string;
  waiters: Set<() => void>;
  timer: ReturnType<typeof setTimeout>;
  pollStepsTimer?: ReturnType<typeof setInterval>;
  cleanupListeners: Array<() => void>;
};

const DEFAULT_COLLAB_TIMEOUT_MS = 5 * 60 * 1000;
const MAX_COLLAB_TIMEOUT_MS = 15 * 60 * 1000;
const MAX_DEMONSTRATED_STEPS = 200;

const sessionsById = new Map<string, InternalCollabSession>();
const activeSessionByProject = new Map<string, string>();

function toPublicState(session: InternalCollabSession): PublicCollabState {
  return {
    collabId: session.collabId,
    projectId: session.projectId,
    tabId: session.tabId,
    mode: session.mode,
    message: session.message,
    status: session.status,
    startedAt: session.startedAt,
    timeoutMs: session.timeoutMs,
    stepCount: session.steps.length,
  };
}

function broadcastCollabState(session: InternalCollabSession): void {
  session.host.notifyRenderer('work-browser-collab-state', {
    projectId: session.projectId,
    collab: session.status === 'waiting' ? toPublicState(session) : null,
  });
}

function wakeWaiters(session: InternalCollabSession): void {
  for (const resolve of [...session.waiters]) {
    session.waiters.delete(resolve);
    resolve();
  }
}

const DEMONSTRATE_RECORDER_SCRIPT = `(() => {
  if (window.__lilkaDemonstrateInstalled) return;
  window.__lilkaDemonstrateInstalled = true;
  window.__lilkaDemonstrateQueue = window.__lilkaDemonstrateQueue || [];

  const SENSITIVE_AUTOCOMPLETE = /password|one-time-code|cc-number|cc-csc|cc-exp/i;

  function isSensitiveField(el) {
    if (!el || !(el instanceof Element)) return false;
    if (el instanceof HTMLInputElement && el.type === 'password') return true;
    const ac = el.getAttribute('autocomplete') || '';
    if (SENSITIVE_AUTOCOMPLETE.test(ac)) return true;
    const name = (el.getAttribute('name') || el.id || '').toLowerCase();
    if (/passw|pwd|secret|otp|token|cvv|cvc/.test(name)) return true;
    return false;
  }

  function selectorFor(el) {
    if (!el || !(el instanceof Element)) return '';
    const testId = el.getAttribute('data-testid') || el.getAttribute('data-test-id');
    if (testId) return '[data-testid="' + CSS.escape(testId) + '"]';
    if (el.id) return '#' + CSS.escape(el.id);
    const name = el.getAttribute('name');
    if (name) return el.tagName.toLowerCase() + '[name="' + CSS.escape(name) + '"]';
    const aria = el.getAttribute('aria-label');
    if (aria) return el.tagName.toLowerCase() + '[aria-label="' + CSS.escape(aria.slice(0, 80)) + '"]';
    const tag = el.tagName.toLowerCase();
    const parent = el.parentElement;
    if (!parent) return tag;
    const siblings = Array.from(parent.children).filter((c) => c.tagName === el.tagName);
    if (siblings.length === 1) return tag;
    return tag + ':nth-of-type(' + (siblings.indexOf(el) + 1) + ')';
  }

  function roleFor(el) {
    if (!el || !(el instanceof Element)) return '';
    return (el.getAttribute('role') || el.tagName || '').toLowerCase();
  }

  function labelFor(el) {
    if (!el || !(el instanceof Element)) return '';
    return (
      el.getAttribute('aria-label') ||
      el.getAttribute('placeholder') ||
      el.getAttribute('title') ||
      (el instanceof HTMLInputElement && ['submit', 'button'].includes(el.type) ? el.value : '') ||
      (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim()
    ).slice(0, 120);
  }

  function pushStep(step) {
    window.__lilkaDemonstrateQueue.push({ ...step, timestamp: new Date().toISOString(), url: location.href });
    if (window.__lilkaDemonstrateQueue.length > ${MAX_DEMONSTRATED_STEPS}) {
      window.__lilkaDemonstrateQueue.shift();
    }
  }

  const onClick = (ev) => {
    if (!ev.isTrusted) return;
    const raw = ev.target;
    if (!(raw instanceof Element)) return;
    const target = raw.closest('button,a,input,select,textarea,[role="button"],[role="link"],[role="tab"],[role="menuitem"]') || raw;
    pushStep({
      type: 'click',
      selector: selectorFor(target),
      role: roleFor(target),
      name: labelFor(target),
      x: Math.round(ev.clientX),
      y: Math.round(ev.clientY),
    });
  };

  const onInput = (ev) => {
    if (!ev.isTrusted) return;
    const el = ev.target;
    if (!(el instanceof Element)) return;
    if (el instanceof HTMLSelectElement) return;
    const sensitive = isSensitiveField(el);
    const val = sensitive
      ? '[REDACTED_SENSITIVE_INPUT]'
      : el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
        ? String(el.value ?? '').slice(0, 300)
        : String(el.textContent ?? '').slice(0, 300);
    const sel = selectorFor(el);
    const last = window.__lilkaDemonstrateQueue[window.__lilkaDemonstrateQueue.length - 1];
    if (last && last.type === 'input' && last.selector === sel) {
      last.value = val;
      last.redacted = sensitive;
      last.timestamp = new Date().toISOString();
      return;
    }
    pushStep({
      type: 'input',
      selector: sel,
      role: roleFor(el),
      name: labelFor(el),
      value: val,
      ...(sensitive ? { redacted: true } : {}),
    });
  };

  const onChange = (ev) => {
    if (!ev.isTrusted) return;
    const el = ev.target;
    if (!(el instanceof HTMLSelectElement)) return;
    const opt = el.selectedOptions?.[0];
    pushStep({
      type: 'select',
      selector: selectorFor(el),
      role: 'combobox',
      name: labelFor(el),
      value: el.value,
      text: opt ? opt.text.trim() : undefined,
    });
  };

  const onKeyDown = (ev) => {
    if (!ev.isTrusted) return;
    const mods = [];
    if (ev.metaKey) mods.push('meta');
    if (ev.ctrlKey) mods.push('control');
    if (ev.altKey) mods.push('alt');
    if (ev.shiftKey) mods.push('shift');
    if (!['Enter', 'Escape', 'Tab'].includes(ev.key) && mods.length === 0) return;
    pushStep({
      type: 'key',
      key: ev.key,
      ...(mods.length > 0 ? { modifiers: mods } : {}),
    });
  };

  window.addEventListener('click', onClick, true);
  window.addEventListener('input', onInput, true);
  window.addEventListener('change', onChange, true);
  window.addEventListener('keydown', onKeyDown, true);

  window.__lilkaDemonstrateCleanup = () => {
    window.removeEventListener('click', onClick, true);
    window.removeEventListener('input', onInput, true);
    window.removeEventListener('change', onChange, true);
    window.removeEventListener('keydown', onKeyDown, true);
    window.__lilkaDemonstrateInstalled = false;
  };
})()`;

async function drainDemonstrateStepsFromPage(wc: WebContents, session: InternalCollabSession): Promise<void> {
  if (wc.isDestroyed()) return;
  try {
    const drained = (await wc.executeJavaScript(
      `(() => {
        const items = Array.isArray(window.__lilkaDemonstrateQueue) ? window.__lilkaDemonstrateQueue.splice(0) : [];
        return items;
      })()`,
      true,
    )) as DemonstratedStep[];
    if (Array.isArray(drained) && drained.length > 0) {
      for (const step of drained) {
        const prev = session.steps[session.steps.length - 1];
        if (step.type === 'input' && prev && prev.type === 'input' && prev.selector === step.selector) {
          session.steps[session.steps.length - 1] = step;
        } else if (session.steps.length < MAX_DEMONSTRATED_STEPS) {
          session.steps.push(step);
        }
      }
      broadcastCollabState(session);
    }
  } catch {
    /* page may be navigating */
  }
}

function attachDemonstrateRecorder(session: InternalCollabSession): void {
  const getWc = () => resolveWorkBrowserWebContents(session.projectId, session.tabId);
  const inject = () => {
    const wc = getWc();
    if (!wc || wc.isDestroyed()) return;
    void wc.executeJavaScript(DEMONSTRATE_RECORDER_SCRIPT, true).catch(() => undefined);
  };

  inject();
  const wc = getWc();
  if (wc && !wc.isDestroyed() && typeof wc.on === 'function') {
    const onDomReady = () => inject();
    const onNavigate = (_event: unknown, url: string) => {
      if (typeof url === 'string' && session.steps.length < MAX_DEMONSTRATED_STEPS) {
        session.steps.push({ type: 'navigate', url, timestamp: new Date().toISOString() });
        broadcastCollabState(session);
      }
    };
    wc.on('dom-ready', onDomReady);
    wc.on('did-navigate', onNavigate);
    wc.on('did-navigate-in-page', onNavigate);
    session.cleanupListeners.push(() => {
      if (!wc.isDestroyed()) {
        wc.removeListener('dom-ready', onDomReady);
        wc.removeListener('did-navigate', onNavigate);
        wc.removeListener('did-navigate-in-page', onNavigate);
        void wc.executeJavaScript('window.__lilkaDemonstrateCleanup?.()', true).catch(() => undefined);
      }
    });
  }

  session.pollStepsTimer = setInterval(() => {
    if (session.status !== 'waiting') return;
    const currentWc = getWc();
    if (currentWc) {
      inject();
      void drainDemonstrateStepsFromPage(currentWc, session);
    }
  }, 600);
}

async function finishSession(session: InternalCollabSession, status: Exclude<WorkBrowserCollabStatus, 'waiting'>): Promise<void> {
  if (session.status !== 'waiting') return;
  clearTimeout(session.timer);
  if (session.pollStepsTimer) clearInterval(session.pollStepsTimer);

  const wc = resolveWorkBrowserWebContents(session.projectId, session.tabId);
  if (wc && !wc.isDestroyed()) {
    if (session.mode === 'demonstrate') {
      await drainDemonstrateStepsFromPage(wc, session);
    }
    session.finalUrl = typeof wc.getURL === 'function' ? wc.getURL() : undefined;
    session.finalTitle = typeof wc.getTitle === 'function' ? wc.getTitle() : undefined;
  }

  for (const cleanup of session.cleanupListeners.splice(0)) {
    try {
      cleanup();
    } catch {
      /* ignore teardown error */
    }
  }

  session.status = status;
  if (activeSessionByProject.get(session.projectId) === session.collabId) {
    activeSessionByProject.delete(session.projectId);
  }
  broadcastCollabState(session);
  wakeWaiters(session);
}

export async function startWorkBrowserCollab(
  host: WorkBrowserHost,
  projectId: string,
  options: { mode: WorkBrowserCollabMode; message: string; tabId?: string; timeoutMs?: number },
): Promise<PublicCollabState> {
  // Cancel any stale active collaboration session on the same project before starting a new one.
  const previousId = activeSessionByProject.get(projectId);
  if (previousId) {
    const prev = sessionsById.get(previousId);
    if (prev && prev.status === 'waiting') {
      await finishSession(prev, 'cancelled');
    }
  }

  const tabs = listWorkBrowserTabs(projectId);
  const chosenTab = (options.tabId ? tabs.find((t) => t.tabId === options.tabId) : null) ?? tabs.find((t) => t.active) ?? tabs[0];
  let tabId = chosenTab?.tabId ?? options.tabId ?? `tab-${randomUUID().slice(0, 8)}`;

  // If the target tab is headless, promote it into the visible WorkBrowserPanel so the user can interact.
  if (chosenTab && isHeadlessWorkBrowserTab(projectId, chosenTab.tabId)) {
    const promotedUrl = chosenTab.url || 'about:blank';
    const promotedTabId = `tab-${randomUUID().slice(0, 8)}`;
    closeHeadlessWorkBrowser(projectId, chosenTab.tabId);
    host.notifyRenderer('work-browser-agent-open-tab', {
      projectId,
      tabId: promotedTabId,
      url: promotedUrl,
      activate: true,
    });
    tabId = promotedTabId;
  } else if (chosenTab) {
    host.notifyRenderer('work-browser-agent-focus-tab', { projectId, tabId: chosenTab.tabId });
  } else {
    host.notifyRenderer('work-browser-agent-ensure-panel', { projectId });
  }

  const timeoutMs = Math.max(5_000, Math.min(options.timeoutMs ?? DEFAULT_COLLAB_TIMEOUT_MS, MAX_COLLAB_TIMEOUT_MS));
  const collabId = `collab-${randomUUID().slice(0, 12)}`;
  const session: InternalCollabSession = {
    collabId,
    projectId,
    tabId,
    mode: options.mode,
    message:
      options.message.trim() ||
      (options.mode === 'handoff' ? 'Complete this step in the browser and click Continue.' : 'Demonstrate the flow and click Finish.'),
    status: 'waiting',
    startedAt: new Date().toISOString(),
    timeoutMs,
    host,
    steps: [],
    waiters: new Set(),
    cleanupListeners: [],
    timer: setTimeout(() => {
      void finishSession(session, 'timeout');
    }, timeoutMs),
  };

  sessionsById.set(collabId, session);
  activeSessionByProject.set(projectId, collabId);

  if (options.mode === 'demonstrate') {
    attachDemonstrateRecorder(session);
  }

  broadcastCollabState(session);
  return toPublicState(session);
}

export async function pollWorkBrowserCollab(projectId: string, collabId: string, waitMs = 15_000): Promise<Record<string, unknown>> {
  const session = sessionsById.get(collabId);
  if (!session || session.projectId !== projectId) {
    throw Object.assign(new Error(`Collaboration session "${collabId}" not found`), { code: 'execution_failed' });
  }

  if (session.status === 'waiting') {
    const boundedWait = Math.max(100, Math.min(waitMs, 25_000));
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        session.waiters.delete(done);
        resolve();
      };
      const timer = setTimeout(done, boundedWait);
      session.waiters.add(done);
    });
  }

  const wc = resolveWorkBrowserWebContents(projectId, session.tabId);
  const url = session.finalUrl ?? (wc && !wc.isDestroyed() && typeof wc.getURL === 'function' ? wc.getURL() : undefined);
  const title = session.finalTitle ?? (wc && !wc.isDestroyed() && typeof wc.getTitle === 'function' ? wc.getTitle() : undefined);

  return {
    ...toPublicState(session),
    ...(url ? { url } : {}),
    ...(title ? { title } : {}),
    ...(session.mode === 'demonstrate' && session.status !== 'waiting' ? { steps: [...session.steps] } : {}),
  };
}

export async function resolveWorkBrowserCollabFromUi(
  projectId: string,
  collabId: string,
  resolution: 'resumed' | 'completed' | 'cancelled',
): Promise<{ ok: boolean; status?: WorkBrowserCollabStatus }> {
  const session = sessionsById.get(collabId);
  if (!session || session.projectId !== projectId) return { ok: false };
  await finishSession(session, resolution);
  return { ok: true, status: session.status };
}

export async function cancelWorkBrowserCollab(projectId: string, collabId?: string): Promise<{ cancelled: boolean; collabId?: string }> {
  const targetId = collabId ?? activeSessionByProject.get(projectId);
  if (!targetId) return { cancelled: false };
  const session = sessionsById.get(targetId);
  if (!session || session.projectId !== projectId) return { cancelled: false };
  await finishSession(session, 'cancelled');
  return { cancelled: true, collabId: targetId };
}

export function getActiveWorkBrowserCollab(projectId: string): PublicCollabState | null {
  const activeId = activeSessionByProject.get(projectId);
  if (!activeId) return null;
  const session = sessionsById.get(activeId);
  if (!session || session.status !== 'waiting') return null;
  return toPublicState(session);
}
