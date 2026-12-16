import type { WebContents } from 'electron';
import { ensureCdpDomain, sendCdpCommand, subscribeCdpEvents } from './work-browser-cdp';
import { checkWorkBrowserAgentPolicy } from './work-browser-profile-store';

const MAX_CAPTURED_REQUESTS = 300;
const MAX_BODY_BYTES = 256 * 1024;
const SENSITIVE_HEADER_RE = /^(?:authorization|cookie|set-cookie|x-auth-token|x-access-token|x-api-key|x-csrf-token|x-xsrf-token)$/i;

export type CapturedNetworkEntry = {
  requestId: string;
  url: string;
  method: string;
  resourceType?: string;
  timestamp: string;
  requestHeaders: Record<string, string>;
  postData?: string;
  status?: number;
  statusText?: string;
  mimeType?: string;
  responseHeaders?: Record<string, string>;
  encodedDataLength?: number;
  failedError?: string;
  finished: boolean;
};

type NetworkCaptureSession = {
  active: boolean;
  projectId: string;
  webContentsId: number;
  urlPattern: string;
  startedAt: string;
  stoppedAt?: string;
  entries: CapturedNetworkEntry[];
  byRequestId: Map<string, CapturedNetworkEntry>;
  unsubscribe?: () => void;
};

const sessionsByContentsId = new Map<number, NetworkCaptureSession>();

function redactHeaders(headers: Record<string, string>, includeAuthHeaders: boolean): Record<string, string> {
  if (includeAuthHeaders) return { ...headers };
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    clean[k] = SENSITIVE_HEADER_RE.test(k) ? '[REDACTED]' : v;
  }
  return clean;
}

function normalizeHeaderRecord(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string') out[k] = v;
    else if (typeof v === 'number' || typeof v === 'boolean') out[k] = String(v);
  }
  return out;
}

export async function startWorkBrowserNetworkCapture(
  wc: WebContents,
  projectId: string,
  options: { urlPattern?: string; clear?: boolean } = {},
): Promise<Record<string, unknown>> {
  const networkEnabled = await ensureCdpDomain(wc, 'Network');
  if (!networkEnabled) {
    throw Object.assign(new Error('CDP Network domain is unavailable'), { code: 'cdp_unavailable' });
  }

  const existing = sessionsByContentsId.get(wc.id);
  if (existing?.unsubscribe) existing.unsubscribe();

  const session: NetworkCaptureSession = {
    active: true,
    projectId,
    webContentsId: wc.id,
    urlPattern: options.urlPattern?.trim().toLowerCase() ?? '',
    startedAt: new Date().toISOString(),
    entries: options.clear !== false || !existing ? [] : [...existing.entries],
    byRequestId: options.clear !== false || !existing ? new Map() : new Map(existing.byRequestId),
  };

  session.unsubscribe = subscribeCdpEvents(wc, (method, params) => {
    if (!session.active) return;
    if (method === 'Network.requestWillBeSent') {
      const requestId = String(params.requestId ?? '');
      const req = (params.request ?? {}) as { url?: string; method?: string; headers?: Record<string, unknown>; postData?: string };
      const url = String(req.url ?? '');
      if (!requestId || (!url.startsWith('http://') && !url.startsWith('https://'))) return;
      if (session.urlPattern && !url.toLowerCase().includes(session.urlPattern)) return;
      if (!checkWorkBrowserAgentPolicy(projectId, url).allowed) return;

      const entry: CapturedNetworkEntry = {
        requestId,
        url,
        method: String(req.method ?? 'GET').toUpperCase(),
        resourceType: typeof params.type === 'string' ? params.type : undefined,
        timestamp: new Date().toISOString(),
        requestHeaders: normalizeHeaderRecord(req.headers),
        ...(typeof req.postData === 'string' ? { postData: req.postData.slice(0, 64 * 1024) } : {}),
        finished: false,
      };
      session.byRequestId.set(requestId, entry);
      session.entries.unshift(entry);
      if (session.entries.length > MAX_CAPTURED_REQUESTS) {
        const evicted = session.entries.pop();
        if (evicted) session.byRequestId.delete(evicted.requestId);
      }
      return;
    }

    if (method === 'Network.responseReceived') {
      const requestId = String(params.requestId ?? '');
      const entry = session.byRequestId.get(requestId);
      if (!entry) return;
      const res = (params.response ?? {}) as { status?: number; statusText?: string; mimeType?: string; headers?: Record<string, unknown> };
      entry.status = typeof res.status === 'number' ? res.status : entry.status;
      entry.statusText = typeof res.statusText === 'string' ? res.statusText : entry.statusText;
      entry.mimeType = typeof res.mimeType === 'string' ? res.mimeType : entry.mimeType;
      entry.responseHeaders = normalizeHeaderRecord(res.headers);
      return;
    }

    if (method === 'Network.loadingFinished') {
      const requestId = String(params.requestId ?? '');
      const entry = session.byRequestId.get(requestId);
      if (!entry) return;
      entry.finished = true;
      if (typeof params.encodedDataLength === 'number') entry.encodedDataLength = params.encodedDataLength;
      return;
    }

    if (method === 'Network.loadingFailed') {
      const requestId = String(params.requestId ?? '');
      const entry = session.byRequestId.get(requestId);
      if (!entry) return;
      entry.finished = true;
      entry.failedError = typeof params.errorText === 'string' ? params.errorText : 'Network error';
    }
  });

  if (typeof wc.once === 'function') {
    wc.once('destroyed', () => {
      session.unsubscribe?.();
      sessionsByContentsId.delete(wc.id);
    });
  }

  sessionsByContentsId.set(wc.id, session);
  return { active: true, startedAt: session.startedAt, urlPattern: session.urlPattern || undefined };
}

export function getWorkBrowserNetworkCaptureStatus(
  wc: WebContents,
  projectId: string,
  options: { urlPattern?: string; method?: string; status?: number; includeAuthHeaders?: boolean; limit?: number } = {},
): Record<string, unknown> {
  const session = sessionsByContentsId.get(wc.id);
  if (!session) {
    return { active: false, count: 0, requests: [] };
  }
  const pattern = options.urlPattern?.trim().toLowerCase() ?? '';
  const method = options.method?.trim().toUpperCase() ?? '';
  const limit = Math.max(1, Math.min(options.limit ?? 50, MAX_CAPTURED_REQUESTS));
  const includeAuth = options.includeAuthHeaders === true;

  const filtered = session.entries.filter((entry) => {
    if (!checkWorkBrowserAgentPolicy(projectId, entry.url).allowed) return false;
    if (pattern && !entry.url.toLowerCase().includes(pattern)) return false;
    if (method && entry.method !== method) return false;
    if (typeof options.status === 'number' && entry.status !== options.status) return false;
    return true;
  });

  return {
    active: session.active,
    startedAt: session.startedAt,
    ...(session.stoppedAt ? { stoppedAt: session.stoppedAt } : {}),
    totalCaptured: session.entries.length,
    count: Math.min(filtered.length, limit),
    requests: filtered.slice(0, limit).map((entry) => ({
      ...entry,
      requestHeaders: redactHeaders(entry.requestHeaders, includeAuth),
      ...(entry.responseHeaders ? { responseHeaders: redactHeaders(entry.responseHeaders, includeAuth) } : {}),
    })),
  };
}

export function stopWorkBrowserNetworkCapture(
  wc: WebContents,
  projectId: string,
  options: { includeAuthHeaders?: boolean; limit?: number } = {},
): Record<string, unknown> {
  const session = sessionsByContentsId.get(wc.id);
  if (session) {
    session.active = false;
    session.stoppedAt = new Date().toISOString();
    session.unsubscribe?.();
    session.unsubscribe = undefined;
  }
  return getWorkBrowserNetworkCaptureStatus(wc, projectId, options);
}

export async function getWorkBrowserNetworkResponseBody(
  wc: WebContents,
  projectId: string,
  requestId: string,
  maxBytes = MAX_BODY_BYTES,
): Promise<Record<string, unknown>> {
  const session = sessionsByContentsId.get(wc.id);
  const entry = session?.byRequestId.get(requestId);
  if (entry) {
    const policy = checkWorkBrowserAgentPolicy(projectId, entry.url);
    if (!policy.allowed) {
      throw Object.assign(new Error(policy.error), { code: policy.code });
    }
  }

  const response = await sendCdpCommand<{ body?: string; base64Encoded?: boolean }>(wc, 'Network.getResponseBody', { requestId });
  const rawBody = typeof response?.body === 'string' ? response.body : '';
  const cap = Math.max(1024, Math.min(maxBytes, MAX_BODY_BYTES));
  const truncated = rawBody.length > cap;
  const body = truncated ? rawBody.slice(0, cap) : rawBody;

  let json: unknown;
  if (!response?.base64Encoded && !truncated && (entry?.mimeType?.includes('json') || body.trim().startsWith('{') || body.trim().startsWith('['))) {
    try {
      json = JSON.parse(body);
    } catch {
      /* keep raw string */
    }
  }

  return {
    requestId,
    ...(entry ? { url: entry.url, method: entry.method, status: entry.status, mimeType: entry.mimeType } : {}),
    base64Encoded: Boolean(response?.base64Encoded),
    truncated,
    byteLength: rawBody.length,
    body,
    ...(json !== undefined ? { json } : {}),
  };
}
