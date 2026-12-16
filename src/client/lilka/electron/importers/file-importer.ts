import { randomUUID } from 'node:crypto';
import { normalizeWorkBrowserUrl } from '../../features/projects/views/browser/normalizeWorkBrowserUrl';
import type { WorkBrowserFolderNode, WorkBrowserTreeNode } from '../../features/projects/views/browser/workBrowserFavoritesStorage';
import type { BrowserFileImportKind } from '../../features/projects/views/browser/workBrowserProfile.types';
import { type ExtractedBrowserData, type ExtractedCookie, type ExtractedLocalStorageOrigin, emptyExtractedData } from './browser-import.types';

function normalizeSameSite(raw: unknown): ExtractedCookie['sameSite'] {
  if (typeof raw !== 'string') return 'unspecified';
  const lowered = raw.trim().toLowerCase();
  if (lowered === 'none' || lowered === 'no_restriction') return 'no_restriction';
  if (lowered === 'lax') return 'lax';
  if (lowered === 'strict') return 'strict';
  return 'unspecified';
}

export function parseCookiesJson(content: string): ExtractedCookie[] {
  const parsed = JSON.parse(content) as unknown;
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { cookies?: unknown }).cookies)
      ? (parsed as { cookies: unknown[] }).cookies
      : [];
  const cookies: ExtractedCookie[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const domain = typeof raw.domain === 'string' ? raw.domain.trim() : '';
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    const value = typeof raw.value === 'string' ? raw.value : '';
    if (!domain || !name) continue;
    const rawExpiry = raw.expirationDate ?? raw.expires ?? raw.expiry;
    const expirationDate = typeof rawExpiry === 'number' && Number.isFinite(rawExpiry) && rawExpiry > 0 ? rawExpiry : undefined;
    cookies.push({
      domain,
      name,
      value,
      path: typeof raw.path === 'string' && raw.path.trim() ? raw.path.trim() : '/',
      secure: raw.secure === true,
      httpOnly: raw.httpOnly === true,
      sameSite: normalizeSameSite(raw.sameSite),
      ...(expirationDate !== undefined ? { expirationDate } : {}),
    });
  }
  return cookies;
}

export function parseNetscapeCookiesTxt(content: string): ExtractedCookie[] {
  const cookies: ExtractedCookie[] = [];
  for (const rawLine of content.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    let httpOnly = false;
    let line = trimmed;
    if (line.startsWith('#HttpOnly_')) {
      httpOnly = true;
      line = line.slice('#HttpOnly_'.length);
    } else if (line.startsWith('#')) {
      continue;
    }
    const cols = line.split('\t');
    if (cols.length < 7) continue;
    const [domain, _includeSubdomains, path, secureRaw, expiryRaw, name, ...valueParts] = cols;
    const value = valueParts.join('\t');
    if (!domain.trim() || !name.trim()) continue;
    const expiry = Number(expiryRaw);
    const expirationDate = Number.isFinite(expiry) && expiry > 0 ? expiry : undefined;
    cookies.push({
      domain: domain.trim(),
      name: name.trim(),
      value,
      path: path.trim() || '/',
      secure: secureRaw.trim().toUpperCase() === 'TRUE',
      httpOnly,
      sameSite: 'unspecified',
      ...(expirationDate !== undefined ? { expirationDate } : {}),
    });
  }
  return cookies;
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

export function parseNetscapeBookmarksHtml(content: string): WorkBrowserTreeNode[] {
  const roots: WorkBrowserTreeNode[] = [];
  const folderStack: WorkBrowserFolderNode[] = [];
  let pendingFolder: WorkBrowserFolderNode | null = null;

  const pushNode = (node: WorkBrowserTreeNode) => {
    const currentFolder = folderStack[folderStack.length - 1];
    if (currentFolder) currentFolder.children.push(node);
    else roots.push(node);
  };

  const tokenRegex = /<(\/?)(dl|h3|a)\b([^>]*)>([^<]*)/gi;
  let match: RegExpExecArray | null = tokenRegex.exec(content);
  while (match !== null) {
    const closing = match[1] === '/';
    const tag = match[2].toLowerCase();
    const attrs = match[3] ?? '';
    const text = decodeHtmlEntities((match[4] ?? '').trim());

    if (tag === 'dl') {
      if (!closing && pendingFolder) {
        folderStack.push(pendingFolder);
        pendingFolder = null;
      } else if (closing && folderStack.length > 0) {
        folderStack.pop();
      }
    } else if (tag === 'h3' && !closing) {
      const folder: WorkBrowserFolderNode = {
        kind: 'folder',
        id: randomUUID(),
        title: text || 'Imported Folder',
        children: [],
      };
      pushNode(folder);
      pendingFolder = folder;
    } else if (tag === 'a' && !closing) {
      const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const rawUrl = decodeHtmlEntities(hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? '');
      const normalized = normalizeWorkBrowserUrl(rawUrl);
      if (normalized) {
        pushNode({
          kind: 'bookmark',
          id: randomUUID(),
          title: text || normalized,
          url: normalized,
        });
      }
    }
    match = tokenRegex.exec(content);
  }
  return roots;
}

export function parseLocalStorageJson(content: string): ExtractedLocalStorageOrigin[] {
  const parsed = JSON.parse(content) as unknown;
  const origins: ExtractedLocalStorageOrigin[] = [];

  const pushOrigin = (rawOrigin: string, rawEntries: unknown) => {
    if (!rawEntries || typeof rawEntries !== 'object' || Array.isArray(rawEntries)) return;
    let origin: string;
    try {
      const url = new URL(rawOrigin);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
      origin = url.origin;
    } catch {
      return;
    }
    const entries: Record<string, string> = {};
    for (const [key, value] of Object.entries(rawEntries)) {
      if (typeof key === 'string' && typeof value === 'string') entries[key] = value;
    }
    if (Object.keys(entries).length > 0) origins.push({ origin, entries });
  };

  if (Array.isArray(parsed)) {
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const record = item as { origin?: unknown; entries?: unknown };
      if (typeof record.origin === 'string') pushOrigin(record.origin, record.entries);
    }
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (typeof obj.origin === 'string' && obj.entries) {
      pushOrigin(obj.origin, obj.entries);
    } else {
      for (const [originKey, entriesVal] of Object.entries(obj)) {
        pushOrigin(originKey, entriesVal);
      }
    }
  }
  return origins;
}

export function detectFileImportKind(fileName: string, content: string): Exclude<BrowserFileImportKind, 'auto'> {
  const lowered = fileName.toLowerCase();
  const trimmed = content.trim();
  if (lowered.endsWith('.html') || lowered.endsWith('.htm') || /NETSCAPE-Bookmark-file/i.test(trimmed)) return 'bookmarks_html';
  if (lowered.endsWith('.txt') || /^# (?:Netscape|HTTP Cookie File)/i.test(trimmed) || /^#HttpOnly_/m.test(trimmed)) return 'cookies_netscape';
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed) && parsed.length > 0 && typeof (parsed[0] as { origin?: unknown }).origin === 'string') {
        return 'local_storage_json';
      }
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        if (Array.isArray(record.cookies)) return 'cookies_json';
        if (typeof record.origin === 'string' || Object.keys(record).some((k) => k.startsWith('http://') || k.startsWith('https://'))) {
          return 'local_storage_json';
        }
      }
    } catch {
      /* fallback below */
    }
    return 'cookies_json';
  }
  return 'cookies_netscape';
}

export function extractBrowserDataFromFile(fileName: string, content: string, requestedKind: BrowserFileImportKind = 'auto'): ExtractedBrowserData {
  const kind = requestedKind === 'auto' ? detectFileImportKind(fileName, content) : requestedKind;
  const result = emptyExtractedData('ready');
  try {
    if (kind === 'cookies_json') result.cookies = parseCookiesJson(content);
    else if (kind === 'cookies_netscape') result.cookies = parseNetscapeCookiesTxt(content);
    else if (kind === 'bookmarks_html') result.bookmarks = parseNetscapeBookmarksHtml(content);
    else if (kind === 'local_storage_json') result.localStorage = parseLocalStorageJson(content);
  } catch (error) {
    result.accessStatus = 'error';
    result.warnings.push(`Failed to parse ${kind} file: ${error instanceof Error ? error.message : String(error)}`);
  }
  return result;
}
