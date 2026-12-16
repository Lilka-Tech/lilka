import type { Session, WebContents } from 'electron';

const MAX_NETWORK_ENTRIES = 200;
const MAX_CONSOLE_ENTRIES = 200;

const AUTH_HEADER_NAMES = new Set(['authorization', 'x-auth-token', 'x-access-token', 'x-api-key', 'x-csrf-token', 'x-xsrf-token']);

export type WorkBrowserNetworkRecord = {
  id: number;
  timestamp: string;
  url: string;
  method: string;
  resourceType: string;
  statusCode?: number;
  error?: string;
  durationMs?: number;
  requestHeaderNames: string[];
  responseHeaderNames?: string[];
  authHeaders?: Record<string, string>;
};

export type WorkBrowserConsoleRecord = {
  timestamp: string;
  webContentsId: number;
  level: 'verbose' | 'info' | 'warning' | 'error';
  message: string;
  sourceId?: string;
  line?: number;
};

type InFlightRequest = {
  record: WorkBrowserNetworkRecord;
  startedAt: number;
};

type ProjectTelemetryState = {
  network: WorkBrowserNetworkRecord[];
  inFlight: Map<number, InFlightRequest>;
  console: WorkBrowserConsoleRecord[];
};

const telemetryByProject = new Map<string, ProjectTelemetryState>();
const observedSessions = new WeakSet<Session>();
const observedGuests = new WeakSet<WebContents>();

function ensureState(projectId: string): ProjectTelemetryState {
  let state = telemetryByProject.get(projectId);
  if (!state) {
    state = { network: [], inFlight: new Map(), console: [] };
    telemetryByProject.set(projectId, state);
  }
  return state;
}

function mapConsoleLevel(level: number | string): WorkBrowserConsoleRecord['level'] {
  if (typeof level === 'string') {
    const normalized = level.toLowerCase();
    if (normalized === 'error' || normalized === 'warning' || normalized === 'info' || normalized === 'verbose') return normalized;
    return 'info';
  }
  if (level >= 3) return 'error';
  if (level === 2) return 'warning';
  if (level === 1) return 'info';
  return 'verbose';
}

export function recordWorkBrowserNetworkStart(
  projectId: string,
  details: { id: number; url: string; method: string; resourceType?: string; requestHeaders?: Record<string, string> },
): void {
  if (!details.url.startsWith('http://') && !details.url.startsWith('https://')) return;
  const state = ensureState(projectId);
  const requestHeaderNames: string[] = [];
  const authHeaders: Record<string, string> = {};
  for (const [name, value] of Object.entries(details.requestHeaders ?? {})) {
    requestHeaderNames.push(name);
    if (AUTH_HEADER_NAMES.has(name.toLowerCase()) && typeof value === 'string' && value.trim()) {
      authHeaders[name] = value;
    }
  }
  const record: WorkBrowserNetworkRecord = {
    id: details.id,
    timestamp: new Date().toISOString(),
    url: details.url,
    method: details.method || 'GET',
    resourceType: details.resourceType || 'other',
    requestHeaderNames,
    ...(Object.keys(authHeaders).length > 0 ? { authHeaders } : {}),
  };
  state.inFlight.set(details.id, { record, startedAt: Date.now() });
  state.network.unshift(record);
  if (state.network.length > MAX_NETWORK_ENTRIES) state.network.length = MAX_NETWORK_ENTRIES;
}

export function recordWorkBrowserNetworkComplete(
  projectId: string,
  details: { id: number; statusCode?: number; error?: string; responseHeaders?: Record<string, string[]> },
): void {
  const state = ensureState(projectId);
  const pending = state.inFlight.get(details.id);
  if (!pending) return;
  state.inFlight.delete(details.id);
  pending.record.durationMs = Math.max(0, Date.now() - pending.startedAt);
  if (typeof details.statusCode === 'number') pending.record.statusCode = details.statusCode;
  if (details.error) pending.record.error = details.error;
  if (details.responseHeaders) pending.record.responseHeaderNames = Object.keys(details.responseHeaders);
}

export function recordWorkBrowserConsoleMessage(
  projectId: string,
  entry: { webContentsId: number; level: number | string; message: string; sourceId?: string; line?: number },
): void {
  const state = ensureState(projectId);
  state.console.unshift({
    timestamp: new Date().toISOString(),
    webContentsId: entry.webContentsId,
    level: mapConsoleLevel(entry.level),
    message: entry.message.slice(0, 2048),
    ...(entry.sourceId ? { sourceId: entry.sourceId } : {}),
    ...(typeof entry.line === 'number' ? { line: entry.line } : {}),
  });
  if (state.console.length > MAX_CONSOLE_ENTRIES) state.console.length = MAX_CONSOLE_ENTRIES;
}

export function attachWorkBrowserSessionTelemetry(targetSession: Session, projectId: string, getDefaultHeaders: () => Record<string, string>): void {
  if (observedSessions.has(targetSession)) return;
  if (!targetSession.webRequest) return;
  observedSessions.add(targetSession);

  targetSession.webRequest.onBeforeSendHeaders((details, callback) => {
    const mergedHeaders: Record<string, string> = { ...(details.requestHeaders ?? {}) };
    const defaults = getDefaultHeaders();
    for (const [key, value] of Object.entries(defaults)) {
      const hasExisting = Object.keys(mergedHeaders).some((existing) => existing.toLowerCase() === key.toLowerCase());
      if (!hasExisting) mergedHeaders[key] = value;
    }
    recordWorkBrowserNetworkStart(projectId, {
      id: details.id,
      url: details.url,
      method: details.method,
      resourceType: details.resourceType,
      requestHeaders: mergedHeaders,
    });
    callback({ requestHeaders: mergedHeaders });
  });

  targetSession.webRequest.onCompleted((details) => {
    recordWorkBrowserNetworkComplete(projectId, {
      id: details.id,
      statusCode: details.statusCode,
      responseHeaders: details.responseHeaders,
    });
  });

  targetSession.webRequest.onErrorOccurred((details) => {
    recordWorkBrowserNetworkComplete(projectId, {
      id: details.id,
      error: details.error,
    });
  });
}

export function attachWorkBrowserGuestConsoleTelemetry(contents: WebContents, projectId: string): void {
  if (observedGuests.has(contents)) return;
  observedGuests.add(contents);
  contents.on('console-message', (event: unknown, legacyLevel?: number, legacyMessage?: string, legacyLine?: number, legacySourceId?: string) => {
    if (event && typeof event === 'object' && 'message' in event) {
      const e = event as { level?: string | number; message?: string; lineNumber?: number; sourceId?: string };
      recordWorkBrowserConsoleMessage(projectId, {
        webContentsId: contents.id,
        level: e.level ?? 'info',
        message: String(e.message ?? ''),
        line: e.lineNumber,
        sourceId: e.sourceId,
      });
      return;
    }
    recordWorkBrowserConsoleMessage(projectId, {
      webContentsId: contents.id,
      level: legacyLevel ?? 1,
      message: String(legacyMessage ?? ''),
      line: legacyLine,
      sourceId: legacySourceId,
    });
  });
}

export function listWorkBrowserNetworkRequests(
  projectId: string,
  options: { urlPattern?: string; method?: string; status?: number; includeAuthHeaders?: boolean; limit?: number } = {},
): WorkBrowserNetworkRecord[] {
  const state = telemetryByProject.get(projectId);
  if (!state) return [];
  const pattern = options.urlPattern?.trim().toLowerCase() ?? '';
  const method = options.method?.trim().toUpperCase() ?? '';
  const limit = Math.max(1, Math.min(options.limit ?? 50, MAX_NETWORK_ENTRIES));
  const includeAuth = options.includeAuthHeaders === true;

  const filtered = state.network.filter((item) => {
    if (pattern && !item.url.toLowerCase().includes(pattern)) return false;
    if (method && item.method.toUpperCase() !== method) return false;
    if (typeof options.status === 'number' && item.statusCode !== options.status) return false;
    return true;
  });

  return filtered.slice(0, limit).map((item) => {
    if (includeAuth) return { ...item, ...(item.authHeaders ? { authHeaders: { ...item.authHeaders } } : {}) };
    const { authHeaders: _omitted, ...safe } = item;
    return safe;
  });
}

export function listWorkBrowserConsoleLogs(
  projectId: string,
  options: { webContentsId?: number; level?: WorkBrowserConsoleRecord['level']; limit?: number } = {},
): WorkBrowserConsoleRecord[] {
  const state = telemetryByProject.get(projectId);
  if (!state) return [];
  const limit = Math.max(1, Math.min(options.limit ?? 50, MAX_CONSOLE_ENTRIES));
  return state.console
    .filter((entry) => {
      if (typeof options.webContentsId === 'number' && entry.webContentsId !== options.webContentsId) return false;
      if (options.level && entry.level !== options.level) return false;
      return true;
    })
    .slice(0, limit);
}

export function clearWorkBrowserTelemetry(projectId: string): void {
  telemetryByProject.delete(projectId);
}
