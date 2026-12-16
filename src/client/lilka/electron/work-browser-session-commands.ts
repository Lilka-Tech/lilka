import { getWorkBrowserPartition } from '../features/projects/views/browser/workBrowserPartition';
import type { WorkBrowserCookieRecord } from '../features/projects/views/browser/workBrowserProfile.types';
import { extractWorkBrowserAuthTokens } from './work-browser-auth-extractor';
import { WORK_BROWSER_BRIDGE_ERROR, type WorkBrowserBridgeCommand, type WorkBrowserBridgeResult } from './work-browser-bridge.types';
import { closeHeadlessWorkBrowser } from './work-browser-headless';
import {
  checkWorkBrowserAgentPolicy,
  deleteWorkBrowserProfileFiles,
  extractDomainFromInput,
  listWorkBrowserAuditEntries,
  listWorkBrowserHistory,
  matchesDomainRule,
  measureDirectoryBytes,
  readPendingLocalStorageSeeds,
  readWorkBrowserProfileConfig,
} from './work-browser-profile-store';
import { getConfiguredWorkBrowserSession } from './work-browser-session';
import { listWorkBrowserTabs, resolveWorkBrowserWebContents } from './work-browser-tab-registry';
import { clearWorkBrowserTelemetry, listWorkBrowserNetworkRequests } from './work-browser-telemetry';

const MAX_FETCH_BODY_BYTES = 256 * 1024;
const ALLOWED_FETCH_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

function mapElectronCookie(cookie: Electron.Cookie, includeValue: boolean): WorkBrowserCookieRecord {
  return {
    domain: cookie.domain ?? '',
    name: cookie.name,
    value: includeValue ? cookie.value : '***',
    path: cookie.path ?? '/',
    secure: Boolean(cookie.secure),
    httpOnly: Boolean(cookie.httpOnly),
    session: Boolean(cookie.session),
    sameSite: cookie.sameSite,
    ...(cookie.expirationDate !== undefined ? { expirationDate: cookie.expirationDate } : {}),
  };
}

export async function handleSessionBridgeCommand(message: WorkBrowserBridgeCommand): Promise<WorkBrowserBridgeResult | null> {
  switch (message.command) {
    case 'get_profile_info': {
      const config = readWorkBrowserProfileConfig(message.projectId);
      const targetSession = getConfiguredWorkBrowserSession(message.projectId);
      const cookies = targetSession.cookies ? await targetSession.cookies.get({}) : [];
      const domainCounts = new Map<string, number>();
      for (const c of cookies) {
        const host = (c.domain ?? '').toLowerCase().replace(/^\.+/, '');
        if (!host) continue;
        domainCounts.set(host, (domainCounts.get(host) ?? 0) + 1);
      }
      const topDomains = [...domainCounts.entries()]
        .map(([domain, count]) => ({ domain, cookies: count }))
        .sort((a, b) => b.cookies - a.cookies)
        .slice(0, 20);
      return {
        ok: true,
        data: {
          projectId: message.projectId,
          partition: getWorkBrowserPartition(message.projectId),
          label: config.label,
          homeUrl: config.homeUrl,
          userAgentMode: config.userAgentMode,
          effectiveUserAgent: typeof targetSession.getUserAgent === 'function' ? targetSession.getUserAgent() : undefined,
          agentAccessPaused: config.agentAccessPaused,
          blockedAgentDomains: config.blockedAgentDomains,
          lastImport: config.lastImport,
          stats: {
            cookieCount: cookies.length,
            domainCount: domainCounts.size,
            topDomains,
            diskBytes: measureDirectoryBytes(targetSession.storagePath),
            historyCount: listWorkBrowserHistory(message.projectId, undefined, 2000).length,
            auditCount: listWorkBrowserAuditEntries(message.projectId, 500).length,
            activeTabCount: listWorkBrowserTabs(message.projectId).length,
            pendingLocalStorageOrigins: readPendingLocalStorageSeeds(message.projectId).length,
          },
        },
      };
    }

    case 'get_cookies': {
      const targetSession = getConfiguredWorkBrowserSession(message.projectId);
      const filter: Electron.CookiesGetFilter = {};
      if (message.url) filter.url = message.url;
      if (message.domain) filter.domain = message.domain;
      if (message.name) filter.name = message.name;
      const includeHttpOnly = message.includeHttpOnly !== false;
      const includeValues = message.includeValues !== false;

      const rawCookies = await targetSession.cookies.get(filter);
      const filtered = rawCookies.filter((cookie) => {
        if (!includeHttpOnly && cookie.httpOnly) return false;
        if (cookie.domain) {
          const policy = checkWorkBrowserAgentPolicy(message.projectId, cookie.domain);
          if (!policy.allowed) return false;
        }
        return true;
      });
      return {
        ok: true,
        data: {
          count: filtered.length,
          cookies: filtered.map((cookie) => mapElectronCookie(cookie, includeValues)),
        },
      };
    }

    case 'set_cookie': {
      const policy = checkWorkBrowserAgentPolicy(message.projectId, message.url || message.domain);
      if (!policy.allowed) return { ok: false, error: policy.error, code: policy.code };

      const targetSession = getConfiguredWorkBrowserSession(message.projectId);
      let url = message.url?.trim() ?? '';
      if (!url && message.domain) {
        const cleanDomain = message.domain.startsWith('.') ? message.domain.slice(1) : message.domain;
        url = `${message.secure !== false ? 'https' : 'http'}://${cleanDomain}${message.path || '/'}`;
      }
      if (!url.startsWith('http://') && !url.startsWith('https://')) {
        return { ok: false, error: 'A valid http(s) url or domain is required to set a cookie', code: WORK_BROWSER_BRIDGE_ERROR.EXECUTION_FAILED };
      }

      await targetSession.cookies.set({
        url,
        name: message.name,
        value: message.value,
        ...(message.domain ? { domain: message.domain } : {}),
        path: message.path || '/',
        secure: message.secure,
        httpOnly: message.httpOnly,
        sameSite: message.sameSite,
        ...(typeof message.expirationDate === 'number' ? { expirationDate: message.expirationDate } : {}),
      });
      if (typeof targetSession.cookies.flushStore === 'function') {
        await targetSession.cookies.flushStore().catch(() => undefined);
      }
      return { ok: true, data: { set: true, url, name: message.name } };
    }

    case 'delete_cookies': {
      const targetSession = getConfiguredWorkBrowserSession(message.projectId);
      if (message.url && message.name) {
        const policy = checkWorkBrowserAgentPolicy(message.projectId, message.url);
        if (!policy.allowed) return { ok: false, error: policy.error, code: policy.code };
        await targetSession.cookies.remove(message.url, message.name);
        if (typeof targetSession.cookies.flushStore === 'function') await targetSession.cookies.flushStore().catch(() => undefined);
        return { ok: true, data: { removed: 1 } };
      }

      const all = await targetSession.cookies.get(message.domain ? { domain: message.domain } : {});
      let removed = 0;
      for (const cookie of all) {
        if (message.name && cookie.name !== message.name) continue;
        if (!cookie.domain) continue;
        if (message.domain) {
          const rule = extractDomainFromInput(message.domain);
          const host = extractDomainFromInput(cookie.domain);
          if (rule && host && !matchesDomainRule(host, rule)) continue;
        }
        const policy = checkWorkBrowserAgentPolicy(message.projectId, cookie.domain);
        if (!policy.allowed) continue;
        const cleanDomain = cookie.domain.startsWith('.') ? cookie.domain.slice(1) : cookie.domain;
        const cookieUrl = `${cookie.secure ? 'https' : 'http'}://${cleanDomain}${cookie.path || '/'}`;
        try {
          await targetSession.cookies.remove(cookieUrl, cookie.name);
          removed += 1;
        } catch {
          /* ignore individual failure */
        }
      }
      if (removed > 0 && typeof targetSession.cookies.flushStore === 'function') {
        await targetSession.cookies.flushStore().catch(() => undefined);
      }
      return { ok: true, data: { removed } };
    }

    case 'extract_auth_tokens': {
      const targetSession = getConfiguredWorkBrowserSession(message.projectId);
      const wc = resolveWorkBrowserWebContents(message.projectId, message.tabId);
      const extracted = await extractWorkBrowserAuthTokens(message.projectId, targetSession, {
        url: message.url,
        domain: message.domain,
        webContents: wc,
        includeValues: message.includeValues,
        sources: message.sources,
      });
      return {
        ok: true,
        data: {
          count: extracted.tokens.length,
          inspectedSources: extracted.inspectedSources,
          ...(extracted.activeTabUrl ? { activeTabUrl: extracted.activeTabUrl } : {}),
          tokens: extracted.tokens,
        },
      };
    }

    case 'network_requests': {
      const requests = listWorkBrowserNetworkRequests(message.projectId, {
        urlPattern: message.urlPattern,
        method: message.method,
        status: message.status,
        includeAuthHeaders: message.includeAuthHeaders,
        limit: message.limit,
      }).filter((req) => checkWorkBrowserAgentPolicy(message.projectId, req.url).allowed);
      return { ok: true, data: { count: requests.length, requests } };
    }

    case 'session_fetch': {
      const targetUrl = message.url.trim();
      if (!targetUrl.startsWith('http://') && !targetUrl.startsWith('https://')) {
        return { ok: false, error: 'session_fetch only supports http(s) URLs', code: WORK_BROWSER_BRIDGE_ERROR.EXECUTION_FAILED };
      }
      const policy = checkWorkBrowserAgentPolicy(message.projectId, targetUrl);
      if (!policy.allowed) return { ok: false, error: policy.error, code: policy.code };

      const method = (message.method ?? 'GET').toUpperCase();
      if (!ALLOWED_FETCH_METHODS.has(method)) {
        return { ok: false, error: `Unsupported HTTP method: ${method}`, code: WORK_BROWSER_BRIDGE_ERROR.EXECUTION_FAILED };
      }

      const targetSession = getConfiguredWorkBrowserSession(message.projectId);
      const timeoutMs = Math.max(1000, Math.min(message.timeoutMs ?? 20_000, 60_000));
      const headers: Record<string, string> = { ...(message.headers ?? {}) };
      if (typeof targetSession.getUserAgent === 'function' && !Object.keys(headers).some((k) => k.toLowerCase() === 'user-agent')) {
        headers['User-Agent'] = targetSession.getUserAgent();
      }

      const fetcher = typeof targetSession.fetch === 'function' ? targetSession.fetch.bind(targetSession) : null;
      if (!fetcher) {
        return { ok: false, error: 'Electron session.fetch is unavailable in this runtime', code: WORK_BROWSER_BRIDGE_ERROR.EXECUTION_FAILED };
      }

      const response = await fetcher(targetUrl, {
        method,
        headers,
        body: method === 'GET' || method === 'HEAD' ? undefined : message.body,
        credentials: 'include',
        redirect: 'follow',
        signal: AbortSignal.timeout(timeoutMs),
      });

      const responseHeaders: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        responseHeaders[key] = value;
      });
      const rawBuffer = Buffer.from(await response.arrayBuffer());
      const truncated = rawBuffer.length > MAX_FETCH_BODY_BYTES;
      const bodyText = rawBuffer.subarray(0, MAX_FETCH_BODY_BYTES).toString('utf8');

      let json: unknown;
      const contentType = response.headers.get('content-type') ?? '';
      if (!truncated && contentType.includes('application/json')) {
        try {
          json = JSON.parse(bodyText);
        } catch {
          /* return plain bodyText */
        }
      }

      return {
        ok: true,
        data: {
          url: response.url || targetUrl,
          status: response.status,
          statusText: response.statusText,
          ok: response.ok,
          headers: responseHeaders,
          body: bodyText,
          ...(json !== undefined ? { json } : {}),
          truncated,
          byteLength: rawBuffer.length,
        },
      };
    }

    case 'delete_profile': {
      closeHeadlessWorkBrowser(message.projectId);
      clearWorkBrowserTelemetry(message.projectId);
      try {
        const targetSession = getConfiguredWorkBrowserSession(message.projectId);
        if (typeof targetSession.clearStorageData === 'function') await targetSession.clearStorageData();
        if (typeof targetSession.clearCache === 'function') await targetSession.clearCache();
      } catch {
        /* best-effort session teardown */
      }
      deleteWorkBrowserProfileFiles(message.projectId);
      return { ok: true, data: { deleted: true, projectId: message.projectId } };
    }

    default:
      return null;
  }
}
