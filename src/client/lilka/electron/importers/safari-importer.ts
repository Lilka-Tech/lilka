import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { normalizeWorkBrowserUrl } from '../../features/projects/views/browser/normalizeWorkBrowserUrl';
import type { WorkBrowserTreeNode } from '../../features/projects/views/browser/workBrowserFavoritesStorage';
import type { BrowserImportSelection } from '../../features/projects/views/browser/workBrowserProfile.types';
import { type ExtractedBrowserData, type ExtractedCookie, emptyExtractedData } from './browser-import.types';
import { isPermissionDeniedError, withSqliteSnapshot } from './sqlite-snapshot';

const execFileAsync = promisify(execFile);
const MAC_ABSOLUTE_EPOCH_OFFSET_SECONDS = 978307200;

function readCString(buf: Buffer, offset: number, limit: number): string {
  if (offset < 0 || offset >= limit) return '';
  let end = offset;
  while (end < limit && buf[end] !== 0) end += 1;
  return buf.subarray(offset, end).toString('utf8');
}

export function parseSafariBinaryCookies(buffer: Buffer, options: { includeExpired?: boolean } = {}): ExtractedCookie[] {
  if (buffer.length < 8 || buffer.subarray(0, 4).toString('ascii') !== 'cook') return [];
  const numPages = buffer.readUInt32BE(4);
  if (numPages === 0 || 8 + numPages * 4 > buffer.length) return [];

  const pageSizes: number[] = [];
  let pos = 8;
  for (let i = 0; i < numPages; i++) {
    pageSizes.push(buffer.readUInt32BE(pos));
    pos += 4;
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  const cookies: ExtractedCookie[] = [];

  for (const pageSize of pageSizes) {
    if (pos + pageSize > buffer.length || pageSize < 12) break;
    const page = buffer.subarray(pos, pos + pageSize);
    pos += pageSize;

    const numCookies = page.readUInt32LE(4);
    if (8 + numCookies * 4 > page.length) continue;

    for (let i = 0; i < numCookies; i++) {
      const cookieOffset = page.readUInt32LE(8 + i * 4);
      if (cookieOffset + 48 > page.length) continue;
      const cookieSize = page.readUInt32LE(cookieOffset);
      if (cookieSize < 48 || cookieOffset + cookieSize > page.length) continue;
      const record = page.subarray(cookieOffset, cookieOffset + cookieSize);

      const flags = record.readUInt32LE(8);
      const urlOffset = record.readUInt32LE(16);
      const nameOffset = record.readUInt32LE(20);
      const pathOffset = record.readUInt32LE(24);
      const valueOffset = record.readUInt32LE(28);
      const expirationMac = record.readDoubleLE(40);

      const domain = readCString(record, urlOffset, record.length);
      const name = readCString(record, nameOffset, record.length);
      const path = readCString(record, pathOffset, record.length) || '/';
      const value = readCString(record, valueOffset, record.length);
      if (!domain || !name) continue;

      const expirationDate = Number.isFinite(expirationMac) && expirationMac > 0 ? Math.floor(expirationMac + MAC_ABSOLUTE_EPOCH_OFFSET_SECONDS) : undefined;
      if (!options.includeExpired && expirationDate !== undefined && expirationDate < nowSeconds) continue;

      cookies.push({
        domain,
        name,
        value,
        path,
        secure: (flags & 0x1) !== 0,
        httpOnly: (flags & 0x4) !== 0,
        sameSite: 'unspecified',
        ...(expirationDate !== undefined ? { expirationDate } : {}),
      });
    }
  }
  return cookies;
}

type SafariPlistBookmark = {
  WebBookmarkType?: string;
  Title?: string;
  URLString?: string;
  URIDictionary?: { title?: string };
  Children?: SafariPlistBookmark[];
};

export function parseSafariBookmarksObject(root: SafariPlistBookmark): WorkBrowserTreeNode[] {
  const convert = (node: SafariPlistBookmark): WorkBrowserTreeNode | null => {
    if (node.WebBookmarkType === 'WebBookmarkTypeLeaf' && typeof node.URLString === 'string') {
      const normalized = normalizeWorkBrowserUrl(node.URLString);
      if (!normalized) return null;
      const title = (node.URIDictionary?.title ?? node.Title ?? '').trim() || normalized;
      return { kind: 'bookmark', id: randomUUID(), title, url: normalized };
    }
    if (node.WebBookmarkType === 'WebBookmarkTypeList' && Array.isArray(node.Children)) {
      const children = node.Children.map(convert).filter((child): child is WorkBrowserTreeNode => child !== null);
      if (children.length === 0) return null;
      const title = (node.Title ?? '').trim();
      if (!title) return { kind: 'folder', id: randomUUID(), title: 'Safari Bookmarks', children };
      return { kind: 'folder', id: randomUUID(), title, children };
    }
    return null;
  };

  if (Array.isArray(root.Children)) {
    return root.Children.map(convert).filter((child): child is WorkBrowserTreeNode => child !== null);
  }
  const single = convert(root);
  return single ? [single] : [];
}

export async function extractSafariProfileData(
  selection: BrowserImportSelection,
  options: { homeDir?: string; cookiesPath?: string; bookmarksPath?: string; historyPath?: string } = {},
): Promise<ExtractedBrowserData> {
  const home = options.homeDir ?? homedir();
  const cookiesPath = options.cookiesPath ?? join(home, 'Library', 'Containers', 'com.apple.Safari', 'Data', 'Library', 'Cookies', 'Cookies.binarycookies');
  const bookmarksPath = options.bookmarksPath ?? join(home, 'Library', 'Safari', 'Bookmarks.plist');
  const historyPath = options.historyPath ?? join(home, 'Library', 'Safari', 'History.db');

  const result = emptyExtractedData('ready');
  let permissionDenied = false;

  if (selection.cookies && existsSync(cookiesPath)) {
    try {
      const raw = readFileSync(cookiesPath);
      result.cookies = parseSafariBinaryCookies(raw, { includeExpired: selection.includeExpiredCookies });
    } catch (error) {
      if (isPermissionDeniedError(error)) permissionDenied = true;
      else result.warnings.push(`Could not read Safari cookies: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (selection.bookmarks && existsSync(bookmarksPath)) {
    try {
      const { stdout } = await execFileAsync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', bookmarksPath], {
        timeout: 15_000,
        maxBuffer: 16 * 1024 * 1024,
      });
      const parsed = JSON.parse(stdout) as SafariPlistBookmark;
      result.bookmarks = parseSafariBookmarksObject(parsed);
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      if (isPermissionDeniedError(error) || /Operation not permitted|Permission denied/i.test(text)) permissionDenied = true;
      else result.warnings.push(`Could not read Safari bookmarks: ${text}`);
    }
  }

  if (selection.history && existsSync(historyPath)) {
    try {
      withSqliteSnapshot(historyPath, (db) => {
        const rows = db
          .prepare(
            `SELECT hi.url AS url, MAX(hv.title) AS title, COUNT(hv.id) AS visits, MAX(hv.visit_time) AS last_visit
             FROM history_items hi
             LEFT JOIN history_visits hv ON hv.history_item = hi.id
             WHERE hi.url LIKE 'http://%' OR hi.url LIKE 'https://%'
             GROUP BY hi.id
             ORDER BY last_visit DESC
             LIMIT 2000`,
          )
          .all() as Array<{ url: string; title: string | null; visits: number; last_visit: number | null }>;
        for (const row of rows) {
          const normalized = normalizeWorkBrowserUrl(row.url);
          if (!normalized) continue;
          const lastMs = row.last_visit ? Math.floor((Number(row.last_visit) + MAC_ABSOLUTE_EPOCH_OFFSET_SECONDS) * 1000) : Date.now();
          result.history.push({
            url: normalized,
            title: row.title?.trim() || normalized,
            visitCount: Math.max(1, Number(row.visits) || 1),
            lastVisitedAt: lastMs,
          });
        }
      });
    } catch (error) {
      if (isPermissionDeniedError(error)) permissionDenied = true;
      else result.warnings.push(`Could not read Safari history: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (selection.localStorage) {
    result.warnings.push('Safari LocalStorage is sandboxed by macOS and is not imported directly.');
  }

  if (permissionDenied) {
    result.accessStatus = 'needs_full_disk_access';
    result.warnings.push(
      'macOS blocked access to Safari files. Grant Full Disk Access to Lilka in System Settings → Privacy & Security → Full Disk Access, or import via exported file.',
    );
  }

  return result;
}
