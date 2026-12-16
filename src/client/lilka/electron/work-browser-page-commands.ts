import type { WebContents } from 'electron';
import { WORK_BROWSER_BRIDGE_ERROR, type WorkBrowserBridgeCommand, type WorkBrowserBridgeResult, type WorkBrowserHost } from './work-browser-bridge.types';
import { getCdpStatus, getPendingDialog, handleWorkBrowserDialog, listWorkBrowserDownloads } from './work-browser-cdp';
import { cancelWorkBrowserCollab, pollWorkBrowserCollab, startWorkBrowserCollab } from './work-browser-collab';
import type { WorkBrowserTarget } from './work-browser-driver.types';
import { applyWorkBrowserEmulation } from './work-browser-emulation';
import { markGuestProtection } from './work-browser-guest-lifecycle';
import { closeHeadlessWorkBrowser, ensureWorkBrowserWebContents, isHeadlessWorkBrowserTab, waitForWebContentsLoadState } from './work-browser-headless';
import {
  dispatchCdpKeyPress,
  performCheck,
  performDrag,
  performHover,
  performMouseAction,
  performSelectOption,
  performUploadFiles,
} from './work-browser-interaction';
import {
  getWorkBrowserNetworkCaptureStatus,
  getWorkBrowserNetworkResponseBody,
  startWorkBrowserNetworkCapture,
  stopWorkBrowserNetworkCapture,
} from './work-browser-network-capture';
import { checkWorkBrowserAgentPolicy } from './work-browser-profile-store';
import { queryWorkBrowserElements, readWorkBrowserPageContent } from './work-browser-reader';
import { findWorkBrowserTab } from './work-browser-tab-registry';
import {
  ensureTabState,
  getTabScriptState,
  isTabReadOnly,
  listTabIdsInGroup,
  resolveSnapshotRefForTab,
  resolveTabIdOrAlias,
  setTabScriptState,
} from './work-browser-tab-state';
import { listWorkBrowserConsoleLogs, listWorkBrowserNetworkRequests } from './work-browser-telemetry';
import { diffWorkBrowserScreenshots, printWorkBrowserPdf } from './work-browser-visual';

const MAX_STORAGE_PAYLOAD_BYTES = 128 * 1024;
const MAX_EVAL_RESULT_BYTES = 128 * 1024;
const MAX_WAIT_TIMEOUT_MS = 30_000;

function tabResolutionError(resolved: 'no_tab' | 'stale_webcontents'): WorkBrowserBridgeResult {
  if (resolved === 'no_tab') {
    return {
      ok: false,
      error: 'No work browser tab is registered for this project',
      code: WORK_BROWSER_BRIDGE_ERROR.NO_TAB,
    };
  }
  return {
    ok: false,
    error: 'Work browser tab webContents is no longer available',
    code: WORK_BROWSER_BRIDGE_ERROR.STALE_WEBCONTENTS,
  };
}

function checkActiveTabPolicy(projectId: string, wc: WebContents, baseDir?: string): WorkBrowserBridgeResult | null {
  const currentUrl = typeof wc.getURL === 'function' ? wc.getURL() : '';
  if (!currentUrl) return null;
  const policy = checkWorkBrowserAgentPolicy(projectId, currentUrl, baseDir);
  return policy.allowed ? null : { ok: false, error: policy.error, code: policy.code };
}

function checkReadOnlyTab(projectId: string, tabId?: string): WorkBrowserBridgeResult | null {
  const resolvedId = resolveTabIdOrAlias(projectId, tabId) ?? findWorkBrowserTab(projectId)?.tabId;
  if (isTabReadOnly(projectId, resolvedId)) {
    return {
      ok: false,
      error: `Tab "${resolvedId}" is configured as readOnly; input and mutation commands are blocked.`,
      code: WORK_BROWSER_BRIDGE_ERROR.TAB_READ_ONLY,
    };
  }
  return null;
}

function normalizeTarget(input: { ref?: string; selector?: string; target?: WorkBrowserTarget }): WorkBrowserTarget {
  return {
    ...(input.target ?? {}),
    ...(input.ref ? { ref: input.ref } : {}),
    ...(input.selector ? { selector: input.selector } : {}),
  };
}

export async function handlePageBridgeCommand(host: WorkBrowserHost, message: WorkBrowserBridgeCommand): Promise<WorkBrowserBridgeResult | null> {
  switch (message.command) {
    case 'close_tab': {
      const targets = new Set<string>();
      if (message.tabId) {
        const resolved = resolveTabIdOrAlias(message.projectId, message.tabId) ?? message.tabId;
        targets.add(resolved);
      }
      for (const raw of message.tabs ?? []) {
        const resolved = resolveTabIdOrAlias(message.projectId, raw) ?? raw;
        targets.add(resolved);
      }
      if (message.group) {
        for (const id of listTabIdsInGroup(message.projectId, message.group)) targets.add(id);
      }

      if (targets.size === 0) {
        return { ok: false, error: 'close_tab requires tabId, tabs, or group', code: WORK_BROWSER_BRIDGE_ERROR.EXECUTION_FAILED };
      }

      const closedIds: string[] = [];
      for (const tabId of targets) {
        if (isHeadlessWorkBrowserTab(message.projectId, tabId)) {
          closeHeadlessWorkBrowser(message.projectId, tabId);
          closedIds.push(tabId);
        } else {
          host.notifyRenderer('work-browser-agent-close-tab', {
            projectId: message.projectId,
            tabId,
          });
          closedIds.push(tabId);
        }
      }

      if (closedIds.length === 1 && message.tabId && !message.tabs && !message.group) {
        const single = closedIds[0];
        if (isHeadlessWorkBrowserTab(message.projectId, single)) {
          return { ok: true, data: { closed: true, tabId: single } };
        }
        return { ok: true, data: { accepted: true, tabId: single } };
      }
      return { ok: true, data: { accepted: true, closed: closedIds, tabId: closedIds[0] ?? '' } };
    }

    case 'reload': {
      const readOnlyBlocked = checkReadOnlyTab(message.projectId, message.tabId);
      if (readOnlyBlocked) return readOnlyBlocked;
      const resolved = await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId });
      if (typeof resolved === 'string') return tabResolutionError(resolved);
      if (message.ignoreCache) resolved.reloadIgnoringCache();
      else resolved.reload();
      if (message.waitUntil) await waitForWebContentsLoadState(resolved, message.waitUntil, 15_000);
      return { ok: true, data: { reloaded: true, url: resolved.getURL() } };
    }

    case 'go_back': {
      const readOnlyBlocked = checkReadOnlyTab(message.projectId, message.tabId);
      if (readOnlyBlocked) return readOnlyBlocked;
      const resolved = await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId });
      if (typeof resolved === 'string') return tabResolutionError(resolved);
      const navHistory = resolved.navigationHistory;
      const canGoBack = navHistory ? navHistory.canGoBack() : resolved.canGoBack();
      if (!canGoBack) return { ok: true, data: { navigated: false, url: resolved.getURL() } };
      if (navHistory) navHistory.goBack();
      else resolved.goBack();
      return { ok: true, data: { navigated: true, url: resolved.getURL() } };
    }

    case 'go_forward': {
      const readOnlyBlocked = checkReadOnlyTab(message.projectId, message.tabId);
      if (readOnlyBlocked) return readOnlyBlocked;
      const resolved = await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId });
      if (typeof resolved === 'string') return tabResolutionError(resolved);
      const navHistory = resolved.navigationHistory;
      const canGoForward = navHistory ? navHistory.canGoForward() : resolved.canGoForward();
      if (!canGoForward) return { ok: true, data: { navigated: false, url: resolved.getURL() } };
      if (navHistory) navHistory.goForward();
      else resolved.goForward();
      return { ok: true, data: { navigated: true, url: resolved.getURL() } };
    }

    case 'get_html': {
      const resolved = await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId });
      if (typeof resolved === 'string') return tabResolutionError(resolved);
      const blocked = checkActiveTabPolicy(message.projectId, resolved, host.profileBaseDir);
      if (blocked) return blocked;
      const tab = findWorkBrowserTab(message.projectId, message.tabId);
      const resolvedRef = message.ref ? resolveSnapshotRefForTab(message.projectId, tab?.tabId, message.ref).resolvedRef : undefined;
      const data = await readWorkBrowserPageContent(resolved, {
        selector: message.selector,
        ref: resolvedRef,
        format: message.format,
        stripScriptsAndStyles: message.stripScriptsAndStyles,
        maxChars: message.maxChars,
        offset: message.offset,
      });
      return { ok: true, data };
    }

    case 'query_elements': {
      const resolved = await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId });
      if (typeof resolved === 'string') return tabResolutionError(resolved);
      const blocked = checkActiveTabPolicy(message.projectId, resolved, host.profileBaseDir);
      if (blocked) return blocked;
      const tab = findWorkBrowserTab(message.projectId, message.tabId);
      const resolvedRef = message.ref ? resolveSnapshotRefForTab(message.projectId, tab?.tabId, message.ref).resolvedRef : undefined;
      const data = await queryWorkBrowserElements(resolved, {
        selector: message.selector,
        ref: resolvedRef,
        role: message.role,
        text: message.text,
        limit: message.limit,
        includeHtml: message.includeHtml,
        styles: message.styles,
      });
      return { ok: true, data };
    }

    case 'hover': {
      const readOnlyBlocked = checkReadOnlyTab(message.projectId, message.tabId);
      if (readOnlyBlocked) return readOnlyBlocked;
      const resolved = await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId });
      if (typeof resolved === 'string') return tabResolutionError(resolved);
      const blocked = checkActiveTabPolicy(message.projectId, resolved, host.profileBaseDir);
      if (blocked) return blocked;
      const tab = findWorkBrowserTab(message.projectId, message.tabId);
      const data = await performHover(resolved, message.projectId, tab?.tabId, {
        target: normalizeTarget(message),
        timeoutMs: message.timeoutMs,
      });
      return { ok: true, data };
    }

    case 'check': {
      const readOnlyBlocked = checkReadOnlyTab(message.projectId, message.tabId);
      if (readOnlyBlocked) return readOnlyBlocked;
      const resolved = await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId });
      if (typeof resolved === 'string') return tabResolutionError(resolved);
      const blocked = checkActiveTabPolicy(message.projectId, resolved, host.profileBaseDir);
      if (blocked) return blocked;
      markGuestProtection(resolved, 'dirty');
      const tab = findWorkBrowserTab(message.projectId, message.tabId);
      const data = await performCheck(resolved, message.projectId, tab?.tabId, {
        target: normalizeTarget(message),
        checked: message.checked !== false,
        timeoutMs: message.timeoutMs,
      });
      return { ok: true, data };
    }

    case 'drag': {
      const readOnlyBlocked = checkReadOnlyTab(message.projectId, message.tabId);
      if (readOnlyBlocked) return readOnlyBlocked;
      const resolved = await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId });
      if (typeof resolved === 'string') return tabResolutionError(resolved);
      const blocked = checkActiveTabPolicy(message.projectId, resolved, host.profileBaseDir);
      if (blocked) return blocked;
      markGuestProtection(resolved, 'dirty');
      const tab = findWorkBrowserTab(message.projectId, message.tabId);
      const data = await performDrag(resolved, message.projectId, tab?.tabId, {
        source: message.source,
        target: message.target,
        steps: message.steps,
        timeoutMs: message.timeoutMs,
      });
      return { ok: true, data };
    }

    case 'mouse': {
      const readOnlyBlocked = checkReadOnlyTab(message.projectId, message.tabId);
      if (readOnlyBlocked) return readOnlyBlocked;
      const resolved = await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId });
      if (typeof resolved === 'string') return tabResolutionError(resolved);
      const blocked = checkActiveTabPolicy(message.projectId, resolved, host.profileBaseDir);
      if (blocked) return blocked;
      markGuestProtection(resolved, 'dirty');
      const data = await performMouseAction(resolved, {
        action: message.action,
        x: message.x,
        y: message.y,
        button: message.button,
        deltaX: message.deltaX,
        deltaY: message.deltaY,
        modifiers: message.modifiers,
      });
      return { ok: true, data };
    }

    case 'upload_files': {
      const readOnlyBlocked = checkReadOnlyTab(message.projectId, message.tabId);
      if (readOnlyBlocked) return readOnlyBlocked;
      const resolved = await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId });
      if (typeof resolved === 'string') return tabResolutionError(resolved);
      const blocked = checkActiveTabPolicy(message.projectId, resolved, host.profileBaseDir);
      if (blocked) return blocked;
      markGuestProtection(resolved, 'dirty');
      const tab = findWorkBrowserTab(message.projectId, message.tabId);
      const data = await performUploadFiles(resolved, message.projectId, tab?.tabId, {
        target: normalizeTarget(message),
        files: message.files,
        timeoutMs: message.timeoutMs,
      });
      return { ok: true, data };
    }

    case 'dialog': {
      const resolved = await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId });
      if (typeof resolved === 'string') return tabResolutionError(resolved);
      if (message.action === 'status') {
        return { ok: true, data: { dialog: getPendingDialog(resolved), cdp: getCdpStatus(resolved) } };
      }
      const data = await handleWorkBrowserDialog(resolved, {
        action: message.action,
        promptText: message.promptText,
        next: message.next,
      });
      return { ok: true, data };
    }

    case 'downloads': {
      const downloads = listWorkBrowserDownloads(message.projectId, message.limit);
      return { ok: true, data: { count: downloads.length, downloads } };
    }

    case 'emulate': {
      const resolved = await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId });
      if (typeof resolved === 'string') return tabResolutionError(resolved);
      const data = await applyWorkBrowserEmulation(resolved, {
        preset: message.preset,
        viewport: message.viewport,
        colorScheme: message.colorScheme,
        reducedMotion: message.reducedMotion,
        offline: message.offline,
        latencyMs: message.latencyMs,
        downloadKbps: message.downloadKbps,
        uploadKbps: message.uploadKbps,
        geolocation: message.geolocation,
        timezoneId: message.timezoneId,
        locale: message.locale,
        userAgent: message.userAgent,
        reset: message.reset,
      });
      return { ok: true, data };
    }

    case 'network_capture': {
      const resolved = await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId });
      if (typeof resolved === 'string') return tabResolutionError(resolved);
      if (message.action === 'start') {
        return {
          ok: true,
          data: await startWorkBrowserNetworkCapture(resolved, message.projectId, {
            urlPattern: message.urlPattern,
            clear: message.clear,
          }),
        };
      }
      if (message.action === 'stop') {
        return {
          ok: true,
          data: stopWorkBrowserNetworkCapture(resolved, message.projectId, {
            includeAuthHeaders: message.includeAuthHeaders,
            limit: message.limit,
          }),
        };
      }
      if (message.action === 'get_body') {
        if (!message.requestId) {
          return { ok: false, error: 'requestId is required for network_capture get_body', code: WORK_BROWSER_BRIDGE_ERROR.EXECUTION_FAILED };
        }
        return {
          ok: true,
          data: await getWorkBrowserNetworkResponseBody(resolved, message.projectId, message.requestId, message.maxBytes),
        };
      }
      return {
        ok: true,
        data: getWorkBrowserNetworkCaptureStatus(resolved, message.projectId, {
          urlPattern: message.urlPattern,
          method: message.method,
          status: message.status,
          includeAuthHeaders: message.includeAuthHeaders,
          limit: message.limit,
        }),
      };
    }

    case 'screenshot_diff': {
      const resolved = message.currentId ? null : await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId });
      if (typeof resolved === 'string') return tabResolutionError(resolved);
      const tab = findWorkBrowserTab(message.projectId, message.tabId);
      const data = await diffWorkBrowserScreenshots(resolved, message.projectId, tab?.tabId ?? message.tabId ?? 'default', {
        baselineId: message.baselineId,
        baselinePath: message.baselinePath,
        currentId: message.currentId,
        fullPage: message.fullPage,
        threshold: message.threshold,
        savePath: message.savePath,
      });
      return { ok: true, data };
    }

    case 'print_pdf': {
      const resolved = await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId });
      if (typeof resolved === 'string') return tabResolutionError(resolved);
      const blocked = checkActiveTabPolicy(message.projectId, resolved, host.profileBaseDir);
      if (blocked) return blocked;
      const data = await printWorkBrowserPdf(resolved, {
        landscape: message.landscape,
        printBackground: message.printBackground,
        scale: message.scale,
        pageRanges: message.pageRanges,
        preferCSSPageSize: message.preferCSSPageSize,
        savePath: message.savePath,
      });
      return { ok: true, data };
    }

    case 'get_tab_state': {
      const tab = findWorkBrowserTab(message.projectId, message.tabId);
      const resolvedTabId = tab?.tabId ?? resolveTabIdOrAlias(message.projectId, message.tabId) ?? 'default';
      return { ok: true, data: { tabId: resolvedTabId, state: getTabScriptState(message.projectId, resolvedTabId) } };
    }

    case 'set_tab_state': {
      const tab = findWorkBrowserTab(message.projectId, message.tabId);
      const resolvedTabId = tab?.tabId ?? resolveTabIdOrAlias(message.projectId, message.tabId) ?? 'default';
      return { ok: true, data: { tabId: resolvedTabId, state: setTabScriptState(message.projectId, resolvedTabId, message.state) } };
    }

    case 'page_events': {
      const tab = findWorkBrowserTab(message.projectId, message.tabId);
      const resolved = tab ? await ensureWorkBrowserWebContents(host, message.projectId, { tabId: tab.tabId }) : null;
      const wc = resolved && typeof resolved !== 'string' ? resolved : null;
      const resolvedTabId = tab?.tabId ?? message.tabId ?? 'default';
      const state = ensureTabState(message.projectId, resolvedTabId);
      const currentUrl = wc && !wc.isDestroyed() && typeof wc.getURL === 'function' ? wc.getURL() : (tab?.url ?? '');
      const currentTitle = wc && !wc.isDestroyed() && typeof wc.getTitle === 'function' ? wc.getTitle() : (tab?.title ?? '');
      const urlChanged = Boolean(state.lastObservedUrl && currentUrl && state.lastObservedUrl !== currentUrl);
      const fromUrl = state.lastObservedUrl;
      state.lastObservedUrl = currentUrl;

      const consoleErrors = listWorkBrowserConsoleLogs(message.projectId, {
        webContentsId: wc?.id,
        level: 'error',
        limit: 10,
      }).filter((e) => !state.lastObservedConsoleTimestamp || e.timestamp > state.lastObservedConsoleTimestamp);
      if (consoleErrors[0]) state.lastObservedConsoleTimestamp = consoleErrors[0].timestamp;

      const failedRequests = listWorkBrowserNetworkRequests(message.projectId, { limit: 30 })
        .filter((req) => (typeof req.statusCode === 'number' && req.statusCode >= 400) || Boolean(req.error))
        .filter((req) => !state.lastObservedNetworkTimestamp || req.timestamp > state.lastObservedNetworkTimestamp)
        .slice(0, 10);
      if (failedRequests[0]) state.lastObservedNetworkTimestamp = failedRequests[0].timestamp;

      const openDialog = wc ? getPendingDialog(wc) : null;
      const botChallengeHint = /captcha|cloudflare|turnstile|just a moment|verify you are human|are you a robot/i.test(`${currentTitle} ${currentUrl}`);

      return {
        ok: true,
        data: {
          tabId: resolvedTabId,
          url: currentUrl,
          title: currentTitle,
          urlChanged,
          ...(urlChanged && fromUrl ? { fromUrl } : {}),
          consoleErrorCount: consoleErrors.length,
          consoleErrors: consoleErrors.map((e) => e.message).slice(0, 5),
          failedRequestCount: failedRequests.length,
          failedRequests: failedRequests.map((r) => ({ method: r.method, url: r.url, statusCode: r.statusCode, error: r.error })).slice(0, 5),
          ...(openDialog ? { openDialog } : {}),
          ...(botChallengeHint ? { botChallengeDetected: true } : {}),
        },
      };
    }

    case 'start_collab': {
      const data = await startWorkBrowserCollab(host, message.projectId, {
        mode: message.mode,
        message: message.message,
        tabId: resolveTabIdOrAlias(message.projectId, message.tabId),
        timeoutMs: message.timeoutMs,
      });
      return { ok: true, data };
    }

    case 'poll_collab': {
      const data = await pollWorkBrowserCollab(message.projectId, message.collabId, message.waitMs);
      return { ok: true, data };
    }

    case 'cancel_collab': {
      const data = await cancelWorkBrowserCollab(message.projectId, message.collabId);
      return { ok: true, data };
    }

    case 'get_storage': {
      const resolved = await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId });
      if (typeof resolved === 'string') return tabResolutionError(resolved);
      const blocked = checkActiveTabPolicy(message.projectId, resolved, host.profileBaseDir);
      if (blocked) return blocked;

      const area = message.area ?? 'both';
      const keys = Array.isArray(message.keys) ? message.keys : null;
      const pattern = message.pattern?.trim() ?? '';
      const payload = (await resolved.executeJavaScript(
        `(() => {
          const area = ${JSON.stringify(area)};
          const keys = ${JSON.stringify(keys)};
          const pattern = ${JSON.stringify(pattern)}.toLowerCase();
          const maxBytes = ${MAX_STORAGE_PAYLOAD_BYTES};
          let usedBytes = 0;
          let truncated = false;
          const readStore = (store) => {
            const out = {};
            try {
              const list = keys ?? Array.from({ length: store.length }, (_, i) => store.key(i)).filter((k) => k !== null);
              for (const k of list) {
                if (pattern && !String(k).toLowerCase().includes(pattern)) continue;
                const val = store.getItem(k);
                if (val === null) continue;
                const size = String(k).length + val.length;
                if (usedBytes + size > maxBytes) { truncated = true; break; }
                usedBytes += size;
                out[k] = val;
              }
            } catch {}
            return out;
          };
          return {
            origin: location.origin,
            url: location.href,
            ...(area === 'local' || area === 'both' ? { localStorage: readStore(window.localStorage) } : {}),
            ...(area === 'session' || area === 'both' ? { sessionStorage: readStore(window.sessionStorage) } : {}),
            truncated,
          };
        })()`,
        true,
      )) as Record<string, unknown>;
      return { ok: true, data: payload };
    }

    case 'set_storage': {
      const readOnlyBlocked = checkReadOnlyTab(message.projectId, message.tabId);
      if (readOnlyBlocked) return readOnlyBlocked;
      const resolved = await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId });
      if (typeof resolved === 'string') return tabResolutionError(resolved);
      const blocked = checkActiveTabPolicy(message.projectId, resolved, host.profileBaseDir);
      if (blocked) return blocked;

      markGuestProtection(resolved, 'dirty');
      const area = message.area === 'session' ? 'sessionStorage' : 'localStorage';
      const action = message.action ?? 'set';
      const data = await resolved.executeJavaScript(
        `(() => {
          const store = window[${JSON.stringify(area)}];
          const action = ${JSON.stringify(action)};
          const entries = ${JSON.stringify(message.entries ?? {})};
          const removeKeys = ${JSON.stringify(message.removeKeys ?? [])};
          let updated = 0;
          if (action === 'clear') {
            store.clear();
            return { origin: location.origin, area: ${JSON.stringify(area)}, cleared: true };
          }
          if (action === 'remove') {
            for (const key of removeKeys) { store.removeItem(String(key)); updated += 1; }
            return { origin: location.origin, area: ${JSON.stringify(area)}, removed: updated };
          }
          for (const [k, v] of Object.entries(entries)) {
            store.setItem(String(k), String(v));
            updated += 1;
          }
          return { origin: location.origin, area: ${JSON.stringify(area)}, updated };
        })()`,
        true,
      );
      return { ok: true, data };
    }

    case 'console_logs': {
      const resolved = message.tabId ? await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId }) : null;
      const webContentsId = resolved && typeof resolved !== 'string' ? resolved.id : undefined;
      const logs = listWorkBrowserConsoleLogs(message.projectId, {
        webContentsId,
        level: message.level,
        limit: message.limit,
      });
      return { ok: true, data: { count: logs.length, logs } };
    }

    case 'evaluate': {
      const resolved = await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId });
      if (typeof resolved === 'string') return tabResolutionError(resolved);
      const blocked = checkActiveTabPolicy(message.projectId, resolved, host.profileBaseDir);
      if (blocked) return blocked;

      const script = message.expression.trim();
      if (!script) return { ok: false, error: 'expression must not be empty', code: WORK_BROWSER_BRIDGE_ERROR.EXECUTION_FAILED };
      const wrapped = `(async () => {
        const __fn = new Function('return (async () => { ' + ${JSON.stringify(script)} + ' })()');
        let __val;
        try {
          __val = await (0, eval)('(' + ${JSON.stringify(script)} + ')');
        } catch {
          __val = await __fn();
        }
        const __serialized = JSON.stringify(__val === undefined ? null : __val);
        if (typeof __serialized === 'string' && __serialized.length > ${MAX_EVAL_RESULT_BYTES}) {
          return { truncated: true, preview: __serialized.slice(0, ${MAX_EVAL_RESULT_BYTES}), byteLength: __serialized.length };
        }
        return { truncated: false, value: __serialized === undefined ? null : JSON.parse(__serialized) };
      })()`;

      const timeoutMs = Math.max(500, Math.min(message.timeoutMs ?? 15_000, 30_000));
      const output = await Promise.race([
        resolved.executeJavaScript(wrapped, true),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`evaluate timed out after ${timeoutMs}ms`)), timeoutMs)),
      ]);
      return { ok: true, data: { url: resolved.getURL(), ...(output as Record<string, unknown>) } };
    }

    case 'wait_for': {
      const resolved = await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId });
      if (typeof resolved === 'string') return tabResolutionError(resolved);

      const timeoutMs = Math.max(200, Math.min(message.timeoutMs ?? 10_000, MAX_WAIT_TIMEOUT_MS));
      if (message.loadState) {
        await waitForWebContentsLoadState(resolved, message.loadState, timeoutMs);
        return { ok: true, data: { matched: true, url: resolved.getURL(), loadState: message.loadState } };
      }

      const selector = message.selector?.trim() ?? '';
      const text = message.text?.trim() ?? '';
      const urlIncludes = message.urlIncludes?.trim() ?? '';
      const fn = message.fn?.trim() ?? '';
      const hidden = message.hidden === true;
      if (!selector && !text && !urlIncludes && !fn) {
        return {
          ok: false,
          error: 'wait_for requires at least one of selector, text, urlIncludes, loadState, or fn',
          code: WORK_BROWSER_BRIDGE_ERROR.EXECUTION_FAILED,
        };
      }

      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (resolved.isDestroyed()) return tabResolutionError('stale_webcontents');
        const currentUrl = resolved.getURL();
        const urlOk = !urlIncludes || currentUrl.includes(urlIncludes);
        let domOk = true;
        if (urlOk && (selector || text || fn)) {
          domOk = Boolean(
            await resolved
              .executeJavaScript(
                `(async () => {
                  const sel = ${JSON.stringify(selector)};
                  const txt = ${JSON.stringify(text)};
                  const hidden = ${hidden ? 'true' : 'false'};
                  const fnSrc = ${JSON.stringify(fn)};
                  if (sel) {
                    const el = document.querySelector(sel);
                    const cs = el && typeof getComputedStyle === 'function' ? getComputedStyle(el) : null;
                    const rect = el ? el.getBoundingClientRect() : null;
                    const vis = Boolean(el && !el.hidden && (!cs || (cs.display !== 'none' && cs.visibility !== 'hidden')) && rect && (rect.width > 0 || rect.height > 0));
                    if (hidden ? vis : !el) return false;
                  }
                  if (txt) {
                    const has = (document.body?.innerText ?? '').includes(txt);
                    if (hidden ? has : !has) return false;
                  }
                  if (fnSrc) {
                    const res = await (0, eval)('(' + fnSrc + ')');
                    const val = typeof res === 'function' ? await res() : res;
                    if (!val) return false;
                  }
                  return true;
                })()`,
                true,
              )
              .catch(() => false),
          );
        }
        if (urlOk && domOk) {
          return { ok: true, data: { matched: true, url: currentUrl } };
        }
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
      return {
        ok: false,
        error: `wait_for timed out after ${timeoutMs}ms`,
        code: WORK_BROWSER_BRIDGE_ERROR.EXECUTION_FAILED,
      };
    }

    case 'press_key': {
      const readOnlyBlocked = checkReadOnlyTab(message.projectId, message.tabId);
      if (readOnlyBlocked) return readOnlyBlocked;
      const resolved = await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId });
      if (typeof resolved === 'string') return tabResolutionError(resolved);
      const blocked = checkActiveTabPolicy(message.projectId, resolved, host.profileBaseDir);
      if (blocked) return blocked;

      const keyCode = message.key.trim();
      if (!keyCode) return { ok: false, error: 'key is required', code: WORK_BROWSER_BRIDGE_ERROR.EXECUTION_FAILED };
      markGuestProtection(resolved, 'dirty');
      const data = await dispatchCdpKeyPress(resolved, keyCode, message.modifiers ?? []);
      return { ok: true, data };
    }

    case 'scroll': {
      const resolved = await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId });
      if (typeof resolved === 'string') return tabResolutionError(resolved);
      const tab = findWorkBrowserTab(message.projectId, message.tabId);

      if (message.wheel || typeof message.deltaX === 'number' || typeof message.deltaY === 'number') {
        const direction = message.direction ?? 'down';
        const amount = Math.max(50, Math.min(Math.trunc(message.amount ?? 500), 10_000));
        const dx = message.deltaX ?? (direction === 'left' ? -amount : direction === 'right' ? amount : 0);
        const dy = message.deltaY ?? (direction === 'up' ? -amount : direction === 'down' ? amount : 0);
        await performMouseAction(resolved, { action: 'wheel', x: 400, y: 400, deltaX: dx, deltaY: dy });
        return { ok: true, data: { wheeled: true, deltaX: dx, deltaY: dy } };
      }

      const rawRef = message.ref?.trim() ?? '';
      const resolvedRef = rawRef ? resolveSnapshotRefForTab(message.projectId, tab?.tabId, rawRef).resolvedRef : '';
      const selector = message.selector?.trim() ?? '';
      const amount = Math.max(50, Math.min(Math.trunc(message.amount ?? 500), 10_000));
      const direction = message.direction ?? 'down';

      const result = await resolved.executeJavaScript(
        `(() => {
          const ref = ${JSON.stringify(resolvedRef)};
          const selector = ${JSON.stringify(selector)};
          if (ref) {
            const el = window.__lilkaSnapshotRefs?.get(ref);
            if (!el || !el.isConnected) return { error: 'stale_ref' };
            el.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'center' });
            return { scrolledToRef: ref, scrollX: window.scrollX, scrollY: window.scrollY };
          }
          if (selector) {
            const el = document.querySelector(selector);
            if (!el) return { error: 'element_not_found' };
            el.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'center' });
            return { scrolledToSelector: selector, scrollX: window.scrollX, scrollY: window.scrollY };
          }
          const dir = ${JSON.stringify(direction)};
          const amt = ${amount};
          const dx = dir === 'left' ? -amt : dir === 'right' ? amt : 0;
          const dy = dir === 'up' ? -amt : dir === 'down' ? amt : 0;
          if (dir === 'top') window.scrollTo(0, 0);
          else if (dir === 'bottom') window.scrollTo(0, document.documentElement.scrollHeight);
          else window.scrollBy(dx, dy);
          return { direction: dir, scrollX: window.scrollX, scrollY: window.scrollY };
        })()`,
        true,
      );
      if (result && typeof result === 'object' && 'error' in result) {
        const errCode = (result as { error?: string }).error;
        if (errCode === 'stale_ref') {
          return { ok: false, error: 'stale_ref: Take a new snapshot before scrolling to a ref', code: WORK_BROWSER_BRIDGE_ERROR.STALE_REF };
        }
        return { ok: false, error: `Selector not found: ${selector}`, code: WORK_BROWSER_BRIDGE_ERROR.ELEMENT_NOT_FOUND };
      }
      return { ok: true, data: result };
    }

    case 'select_option': {
      const readOnlyBlocked = checkReadOnlyTab(message.projectId, message.tabId);
      if (readOnlyBlocked) return readOnlyBlocked;
      const resolved = await ensureWorkBrowserWebContents(host, message.projectId, { tabId: message.tabId });
      if (typeof resolved === 'string') return tabResolutionError(resolved);
      const blocked = checkActiveTabPolicy(message.projectId, resolved, host.profileBaseDir);
      if (blocked) return blocked;

      markGuestProtection(resolved, 'dirty');
      const tab = findWorkBrowserTab(message.projectId, message.tabId);
      const data = await performSelectOption(resolved, message.projectId, tab?.tabId, {
        target: normalizeTarget(message),
        value: message.value,
        label: message.label,
        index: message.index,
        values: message.values,
        timeoutMs: message.timeoutMs,
      });
      return { ok: true, data };
    }

    default:
      return null;
  }
}
