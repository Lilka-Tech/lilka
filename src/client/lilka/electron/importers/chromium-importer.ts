import { execFile } from 'node:child_process';
import { createDecipheriv, createHash, pbkdf2Sync, randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { normalizeWorkBrowserUrl } from '../../features/projects/views/browser/normalizeWorkBrowserUrl';
import type { WorkBrowserTreeNode } from '../../features/projects/views/browser/workBrowserFavoritesStorage';
import type { BrowserImportSelection, WorkBrowserHistoryEntry } from '../../features/projects/views/browser/workBrowserProfile.types';
import { type ExtractedBrowserData, type ExtractedCookie, emptyExtractedData } from './browser-import.types';
import { readChromiumLocalStorageDirectory } from './chromium-leveldb-reader';
import { withSqliteSnapshot } from './sqlite-snapshot';

const execFileAsync = promisify(execFile);

const WEBKIT_EPOCH_OFFSET_SECONDS = 11644473600;
const CHROMIUM_MAC_IV = Buffer.alloc(16, 0x20); // 16 ASCII spaces

export type ChromiumKeychainResolver = (serviceName: string) => Promise<string | null>;

export type ExtractedPinnedTab = {
  title: string;
  url: string;
  isFavorite?: boolean;
};

export type DiaPinnedTabsResolverResult = {
  tabs: ExtractedPinnedTab[];
  warning?: string;
};

export type DiaPinnedTabsResolver = (profileName: string) => Promise<DiaPinnedTabsResolverResult>;

const DIA_PINNED_TABS_APPLESCRIPT = `
on run argv
  set targetName to item 1 of argv
  set sep to character id 9
  tell application "Dia"
    if (count of windows) is 0 then return "__NO_WINDOWS__"
    set outLines to {}
    repeat with w in windows
      repeat with p in profiles of w
        if (name of p) is targetName then
          repeat with t in tabs of p
            set isFav to false
            set isPin to false
            try
              set isFav to (isFavorite of t)
            end try
            try
              set isPin to (isPinned of t)
            end try
            if isFav or isPin then
              set tabUrl to ""
              set tabTitle to ""
              try
                set tabUrl to (URL of t) as text
              end try
              try
                set tabTitle to (title of t) as text
              end try
              if tabUrl is not "" then
                set kindTag to "pin"
                if isFav then set kindTag to "fav"
                set end of outLines to kindTag & sep & tabUrl & sep & tabTitle
              end if
            end if
          end repeat
          exit repeat
        end if
      end repeat
      if (count of outLines) > 0 then exit repeat
    end repeat
    set AppleScript's text item delimiters to linefeed
    return outLines as text
  end tell
end run
`;

export function parseDiaPinnedTabsOutput(rawOutput: string): ExtractedPinnedTab[] {
  const tabs: ExtractedPinnedTab[] = [];
  for (const rawLine of rawOutput.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const firstTab = line.indexOf('\t');
    if (firstTab === -1) continue;
    const secondTab = line.indexOf('\t', firstTab + 1);
    const kind = line.slice(0, firstTab).trim().toLowerCase();
    const rawUrl = (secondTab === -1 ? line.slice(firstTab + 1) : line.slice(firstTab + 1, secondTab)).trim();
    const rawTitle = (secondTab === -1 ? '' : line.slice(secondTab + 1)).replace(/[\r\n\t]+/g, ' ').trim();
    const normalized = normalizeWorkBrowserUrl(rawUrl);
    if (!normalized) continue;
    tabs.push({
      url: normalized,
      title: rawTitle || normalized,
      isFavorite: kind === 'fav',
    });
  }
  return tabs;
}

async function isDiaRunningOnMac(): Promise<boolean> {
  try {
    await execFileAsync('/usr/bin/pgrep', ['-x', 'Dia'], { timeout: 2_000, maxBuffer: 4096 });
    return true;
  } catch {
    return false;
  }
}

async function defaultMacDiaPinnedTabsResolver(profileName: string): Promise<DiaPinnedTabsResolverResult> {
  const trimmedName = profileName.trim();
  if (!trimmedName) return { tabs: [] };
  if (!(await isDiaRunningOnMac())) {
    return {
      tabs: [],
      warning: 'Dia is not running; open Dia to include pinned and favorite tabs as bookmarks.',
    };
  }
  try {
    const { stdout } = await execFileAsync('/usr/bin/osascript', ['-e', DIA_PINNED_TABS_APPLESCRIPT, trimmedName], {
      timeout: 12_000,
      maxBuffer: 1024 * 1024,
    });
    if (stdout.trim() === '__NO_WINDOWS__') {
      return {
        tabs: [],
        warning: 'Dia has no open windows; open a Dia window to include pinned and favorite tabs as bookmarks.',
      };
    }
    return { tabs: parseDiaPinnedTabsOutput(stdout) };
  } catch {
    return {
      tabs: [],
      warning:
        'Could not read Dia pinned tabs via macOS Automation. Allow Automation access for Dia in System Settings > Privacy & Security > Automation to import pins as bookmarks.',
    };
  }
}

function readPickleString(payload: Buffer, pos: number): [string | null, number] {
  if (pos + 4 > payload.length) return [null, payload.length];
  const len = payload.readUInt32LE(pos);
  const start = pos + 4;
  if (start + len > payload.length) return [null, payload.length];
  const value = payload.subarray(start, start + len).toString('utf8');
  const aligned = (len + 3) & ~3;
  return [value, start + aligned];
}

function readPickleString16(payload: Buffer, pos: number): [string | null, number] {
  if (pos + 4 > payload.length) return [null, payload.length];
  const charLen = payload.readUInt32LE(pos);
  const byteLen = charLen * 2;
  const start = pos + 4;
  if (start + byteLen > payload.length) return [null, payload.length];
  const value = payload.subarray(start, start + byteLen).toString('utf16le');
  const aligned = (byteLen + 3) & ~3;
  return [value, start + aligned];
}

export function parseChromiumSessionPinnedTabs(buf: Buffer): ExtractedPinnedTab[] {
  if (buf.length < 8 || buf.subarray(0, 4).toString('ascii') !== 'SNSS') return [];
  type TabState = {
    windowId: number;
    index: number;
    selectedNav: number;
    pinned: boolean;
    closed: boolean;
    navs: Map<number, { url: string; title: string }>;
  };
  const tabs = new Map<number, TabState>();
  const closedWindows = new Set<number>();
  const getTab = (tabId: number): TabState => {
    let tab = tabs.get(tabId);
    if (!tab) {
      tab = { windowId: 0, index: 0, selectedNav: 0, pinned: false, closed: false, navs: new Map() };
      tabs.set(tabId, tab);
    }
    return tab;
  };

  let offset = 8;
  while (offset + 2 <= buf.length) {
    const size = buf.readUInt16LE(offset);
    offset += 2;
    if (size === 0 || offset + size > buf.length) break;
    const cmdId = buf[offset];
    const payload = buf.subarray(offset + 1, offset + size);
    offset += size;

    if (cmdId === 0 && payload.length >= 8) {
      const windowId = payload.readInt32LE(0);
      const tabId = payload.readInt32LE(4);
      getTab(tabId).windowId = windowId;
    } else if (cmdId === 2 && payload.length >= 8) {
      const tabId = payload.readInt32LE(0);
      const index = payload.readInt32LE(4);
      getTab(tabId).index = index;
    } else if (cmdId === 6 && payload.length >= 12) {
      const tabId = payload.readInt32LE(4);
      const navIndex = payload.readInt32LE(8);
      const [url, nextPos] = readPickleString(payload, 12);
      const [title] = readPickleString16(payload, nextPos);
      if (url) {
        getTab(tabId).navs.set(navIndex, { url, title: (title ?? '').trim() });
      }
    } else if (cmdId === 7 && payload.length >= 8) {
      const tabId = payload.readInt32LE(0);
      const selectedNav = payload.readInt32LE(4);
      getTab(tabId).selectedNav = selectedNav;
    } else if (cmdId === 12 && payload.length >= 5) {
      const tabId = payload.readInt32LE(0);
      getTab(tabId).pinned = payload[4] !== 0;
    } else if (cmdId === 16 && payload.length >= 4) {
      const tabId = payload.readInt32LE(0);
      getTab(tabId).closed = true;
    } else if (cmdId === 17 && payload.length >= 4) {
      closedWindows.add(payload.readInt32LE(0));
    }
  }

  return [...tabs.values()]
    .filter((tab) => tab.pinned && !tab.closed && !closedWindows.has(tab.windowId))
    .sort((a, b) => a.windowId - b.windowId || a.index - b.index)
    .flatMap((tab) => {
      const nav = tab.navs.get(tab.selectedNav) ?? [...tab.navs.values()].pop();
      if (!nav) return [];
      const normalized = normalizeWorkBrowserUrl(nav.url);
      if (!normalized) return [];
      return [{ url: normalized, title: nav.title || normalized }];
    });
}

export function extractChromiumDiskPinnedTabs(profilePath: string): ExtractedPinnedTab[] {
  const out: ExtractedPinnedTab[] = [];
  const seen = new Set<string>();
  const push = (rawUrl: string, rawTitle?: string) => {
    const normalized = normalizeWorkBrowserUrl(rawUrl);
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    out.push({ url: normalized, title: rawTitle?.trim() || normalized });
  };

  const securePrefsPath = join(profilePath, 'Secure Preferences');
  if (existsSync(securePrefsPath)) {
    try {
      const parsed = JSON.parse(readFileSync(securePrefsPath, 'utf8')) as { pinned_tabs?: unknown[] };
      if (Array.isArray(parsed.pinned_tabs)) {
        for (const item of parsed.pinned_tabs) {
          if (typeof item === 'string') {
            push(item);
          } else if (item && typeof item === 'object') {
            const record = item as { url?: unknown; title?: unknown };
            if (typeof record.url === 'string') push(record.url, typeof record.title === 'string' ? record.title : undefined);
          }
        }
      }
    } catch {
      /* ignore malformed Secure Preferences */
    }
  }

  const sessionsDir = join(profilePath, 'Sessions');
  if (existsSync(sessionsDir)) {
    try {
      const sessionFiles = readdirSync(sessionsDir)
        .filter((name) => name.startsWith('Session_'))
        .sort();
      const latest = sessionFiles[sessionFiles.length - 1];
      if (latest) {
        const sessionTabs = parseChromiumSessionPinnedTabs(readFileSync(join(sessionsDir, latest)));
        for (const tab of sessionTabs) push(tab.url, tab.title);
      }
    } catch {
      /* ignore unreadable session files */
    }
  }

  return out;
}

export function mergePinnedTabsIntoBookmarks(bookmarks: WorkBrowserTreeNode[], pinnedTabs: ExtractedPinnedTab[]): WorkBrowserTreeNode[] {
  if (pinnedTabs.length === 0) return bookmarks;
  const ordered = [...pinnedTabs.filter((tab) => tab.isFavorite), ...pinnedTabs.filter((tab) => !tab.isFavorite)];
  const seen = new Set<string>();
  const pinnedNodes: WorkBrowserTreeNode[] = [];
  for (const tab of ordered) {
    const normalized = normalizeWorkBrowserUrl(tab.url);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    pinnedNodes.push({
      kind: 'bookmark',
      id: randomUUID(),
      title: tab.title.trim() || normalized,
      url: normalized,
    });
  }
  if (pinnedNodes.length === 0) return bookmarks;
  const dedupeExisting = (nodes: WorkBrowserTreeNode[]): WorkBrowserTreeNode[] => {
    const out: WorkBrowserTreeNode[] = [];
    for (const node of nodes) {
      if (node.kind === 'bookmark') {
        if (seen.has(node.url)) continue;
        seen.add(node.url);
        out.push(node);
      } else {
        const children = dedupeExisting(node.children);
        if (children.length > 0) out.push({ ...node, children });
      }
    }
    return out;
  };
  return [...pinnedNodes, ...dedupeExisting(bookmarks)];
}

async function defaultMacKeychainSecret(serviceName: string): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('/usr/bin/security', ['find-generic-password', '-w', '-s', serviceName], {
      timeout: 30_000,
      maxBuffer: 8192,
    });
    const secret = stdout.trim();
    return secret || null;
  } catch {
    return null;
  }
}

async function defaultLinuxSecret(browserId: 'chrome' | 'dia'): Promise<string> {
  try {
    const appName = browserId === 'dia' ? 'dia' : 'chrome';
    const { stdout } = await execFileAsync('secret-tool', ['lookup', 'application', appName], {
      timeout: 5_000,
      maxBuffer: 8192,
    });
    const secret = stdout.trim();
    if (secret) return secret;
  } catch {
    /* fall back to Chromium's Linux default password */
  }
  return 'peanuts';
}

export function deriveChromiumCookieKey(secret: string, platform: NodeJS.Platform): Buffer {
  const iterations = platform === 'darwin' ? 1003 : 1;
  return pbkdf2Sync(Buffer.from(secret, 'utf8'), Buffer.from('saltysalt', 'utf8'), iterations, 16, 'sha1');
}

export function decryptChromiumCookieValue(encryptedValue: Uint8Array | Buffer, key: Buffer, options: { hostKey: string; dbVersion: number }): string | null {
  const buf = Buffer.isBuffer(encryptedValue) ? encryptedValue : Buffer.from(encryptedValue);
  if (buf.length === 0) return '';
  const prefix = buf.subarray(0, 3).toString('ascii');
  if (prefix !== 'v10' && prefix !== 'v11') return null;

  try {
    const decipher = createDecipheriv('aes-128-cbc', key, CHROMIUM_MAC_IV);
    const decrypted = Buffer.concat([decipher.update(buf.subarray(3)), decipher.final()]);
    if (options.dbVersion >= 24 && decrypted.length >= 32) {
      const expectedDigest = createHash('sha256').update(options.hostKey, 'utf8').digest();
      if (decrypted.subarray(0, 32).equals(expectedDigest)) {
        return decrypted.subarray(32).toString('utf8');
      }
      // Fallback: Chromium 130+ always prepends 32-byte host_key digest on schema >= 24
      return decrypted.subarray(32).toString('utf8');
    }
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

function mapChromiumSameSite(raw: unknown): ExtractedCookie['sameSite'] {
  if (raw === 0) return 'no_restriction';
  if (raw === 1) return 'lax';
  if (raw === 2) return 'strict';
  return 'unspecified';
}

function chromiumSecondsToUnixSeconds(webkitSeconds: number): number | undefined {
  if (!Number.isFinite(webkitSeconds) || webkitSeconds <= 0) return undefined;
  const unixSeconds = Math.floor(webkitSeconds - WEBKIT_EPOCH_OFFSET_SECONDS);
  return unixSeconds > 0 ? unixSeconds : undefined;
}

function chromiumSecondsToUnixMs(webkitSeconds: number): number {
  const seconds = chromiumSecondsToUnixSeconds(webkitSeconds);
  return seconds ? seconds * 1000 : Date.now();
}

type RawChromiumBookmark = {
  type?: string;
  name?: string;
  url?: string;
  children?: RawChromiumBookmark[];
};

function convertChromiumBookmarkNode(node: RawChromiumBookmark): WorkBrowserTreeNode | null {
  const title = (node.name ?? '').trim();
  if (node.type === 'url' && typeof node.url === 'string') {
    const normalized = normalizeWorkBrowserUrl(node.url);
    if (!normalized) return null;
    return {
      kind: 'bookmark',
      id: randomUUID(),
      title: title || normalized,
      url: normalized,
    };
  }
  if (node.type === 'folder' && Array.isArray(node.children)) {
    const children = node.children.map(convertChromiumBookmarkNode).filter((child): child is WorkBrowserTreeNode => child !== null);
    if (children.length === 0) return null;
    return {
      kind: 'folder',
      id: randomUUID(),
      title: title || 'Imported Folder',
      children,
    };
  }
  return null;
}

export function parseChromiumBookmarksJson(rawJson: string): WorkBrowserTreeNode[] {
  try {
    const parsed = JSON.parse(rawJson) as { roots?: Record<string, RawChromiumBookmark> };
    const roots = parsed.roots ?? {};
    const out: WorkBrowserTreeNode[] = [];
    for (const rootKey of ['bookmark_bar', 'other', 'synced']) {
      const rootNode = roots[rootKey];
      if (!rootNode) continue;
      if (Array.isArray(rootNode.children)) {
        for (const child of rootNode.children) {
          const converted = convertChromiumBookmarkNode(child);
          if (converted) out.push(converted);
        }
      } else {
        const converted = convertChromiumBookmarkNode(rootNode);
        if (converted) out.push(converted);
      }
    }
    return out;
  } catch {
    return [];
  }
}

export async function extractChromiumProfileData(
  profilePath: string,
  browserId: 'chrome' | 'dia',
  selection: BrowserImportSelection,
  options: {
    platform?: NodeJS.Platform;
    profileName?: string;
    keychainResolver?: ChromiumKeychainResolver;
    diaPinnedTabsResolver?: DiaPinnedTabsResolver;
    skipCookieDecryption?: boolean;
    skipPinnedTabsAutomation?: boolean;
  } = {},
): Promise<ExtractedBrowserData> {
  const platform = options.platform ?? process.platform;
  const result = emptyExtractedData('ready');

  if (selection.cookies) {
    const cookiePath = existsSync(join(profilePath, 'Network', 'Cookies')) ? join(profilePath, 'Network', 'Cookies') : join(profilePath, 'Cookies');
    if (existsSync(cookiePath)) {
      let derivedKey: Buffer | null = null;
      let hasV20Cookies = false;

      if (!options.skipCookieDecryption) {
        if (platform === 'darwin') {
          const service = browserId === 'dia' ? 'Dia Safe Storage' : 'Chrome Safe Storage';
          const resolver = options.keychainResolver ?? defaultMacKeychainSecret;
          let secret = await resolver(service);
          if (!secret && browserId === 'dia') {
            secret = await resolver('Chromium Safe Storage');
          }
          if (!secret) {
            result.accessStatus = 'keychain_denied';
            result.warnings.push(`macOS Keychain access to "${service}" was denied or unavailable; encrypted cookies could not be decrypted.`);
          } else {
            derivedKey = deriveChromiumCookieKey(secret, platform);
          }
        } else if (platform === 'linux') {
          const secret = options.keychainResolver
            ? ((await options.keychainResolver(browserId === 'dia' ? 'Dia Safe Storage' : 'Chrome Safe Storage')) ?? 'peanuts')
            : await defaultLinuxSecret(browserId);
          derivedKey = deriveChromiumCookieKey(secret, platform);
        } else if (platform === 'win32') {
          result.warnings.push(
            'Modern Chrome on Windows uses App-Bound Encryption (v20), which blocks external decryption. Use file import (cookies.json/cookies.txt) if cookies are skipped.',
          );
        }
      }

      try {
        withSqliteSnapshot(cookiePath, (db) => {
          let dbVersion = 0;
          try {
            const metaRow = db.prepare(`SELECT value FROM meta WHERE key = 'version'`).get() as { value?: string | number } | undefined;
            dbVersion = Number(metaRow?.value ?? 0) || 0;
          } catch {
            dbVersion = 0;
          }

          const rows = db
            .prepare(
              `SELECT host_key, name, value, encrypted_value, path, CAST(expires_utc / 1000000 AS INTEGER) AS expires_webkit_sec, is_secure, is_httponly, samesite
               FROM cookies`,
            )
            .all() as Array<{
            host_key: string;
            name: string;
            value: string;
            encrypted_value: Uint8Array | null;
            path: string;
            expires_webkit_sec: number;
            is_secure: number;
            is_httponly: number;
            samesite: number;
          }>;

          const nowSeconds = Math.floor(Date.now() / 1000);
          for (const row of rows) {
            if (!row.host_key || !row.name) continue;
            const expirationDate = chromiumSecondsToUnixSeconds(Number(row.expires_webkit_sec ?? 0));
            if (!selection.includeExpiredCookies && expirationDate !== undefined && expirationDate < nowSeconds) continue;

            let cookieValue = typeof row.value === 'string' ? row.value : '';
            if (!cookieValue && row.encrypted_value && row.encrypted_value.length > 0) {
              const prefix = Buffer.from(row.encrypted_value.subarray(0, 3)).toString('ascii');
              if (prefix === 'v20') {
                hasV20Cookies = true;
                if (!options.skipCookieDecryption) continue;
              }
              if (options.skipCookieDecryption) {
                cookieValue = '<encrypted>';
              } else if (derivedKey) {
                const decrypted = decryptChromiumCookieValue(row.encrypted_value, derivedKey, {
                  hostKey: row.host_key,
                  dbVersion,
                });
                if (decrypted === null) continue;
                cookieValue = decrypted;
              } else {
                continue;
              }
            }

            result.cookies.push({
              domain: row.host_key,
              name: row.name,
              value: cookieValue,
              path: row.path || '/',
              secure: Boolean(row.is_secure),
              httpOnly: Boolean(row.is_httponly),
              sameSite: mapChromiumSameSite(row.samesite),
              ...(expirationDate !== undefined ? { expirationDate } : {}),
            });
          }
        });
      } catch (error) {
        result.warnings.push(`Could not read cookies database: ${error instanceof Error ? error.message : String(error)}`);
      }

      if (hasV20Cookies) {
        result.warnings.push('Some cookies use App-Bound Encryption (v20) and were skipped.');
      }
    }
  }

  if (selection.bookmarks) {
    const bookmarksPath = join(profilePath, 'Bookmarks');
    if (existsSync(bookmarksPath)) {
      try {
        result.bookmarks = parseChromiumBookmarksJson(readFileSync(bookmarksPath, 'utf8'));
      } catch (error) {
        result.warnings.push(`Could not read bookmarks: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    const pinnedTabs: ExtractedPinnedTab[] = [];
    if (browserId === 'dia' && platform === 'darwin' && !options.skipPinnedTabsAutomation) {
      const resolver = options.diaPinnedTabsResolver ?? defaultMacDiaPinnedTabsResolver;
      const profileName = options.profileName?.trim() || '';
      if (profileName) {
        const diaPinned = await resolver(profileName);
        pinnedTabs.push(...diaPinned.tabs);
        if (diaPinned.warning) result.warnings.push(diaPinned.warning);
      }
    }

    const diskPinned = extractChromiumDiskPinnedTabs(profilePath);
    if (diskPinned.length > 0) pinnedTabs.push(...diskPinned);

    if (pinnedTabs.length > 0) {
      result.bookmarks = mergePinnedTabsIntoBookmarks(result.bookmarks, pinnedTabs);
    }
  }

  if (selection.history) {
    const historyPath = join(profilePath, 'History');
    if (existsSync(historyPath)) {
      try {
        withSqliteSnapshot(historyPath, (db) => {
          const rows = db
            .prepare(
              `SELECT url, title, visit_count, CAST(last_visit_time / 1000000 AS INTEGER) AS last_visit_webkit_sec
               FROM urls
               WHERE url LIKE 'http://%' OR url LIKE 'https://%'
               ORDER BY last_visit_time DESC
               LIMIT 2000`,
            )
            .all() as Array<{ url: string; title: string; visit_count: number; last_visit_webkit_sec: number }>;

          for (const row of rows) {
            const normalized = normalizeWorkBrowserUrl(row.url);
            if (!normalized) continue;
            const entry: WorkBrowserHistoryEntry = {
              url: normalized,
              title: (row.title ?? '').trim() || normalized,
              visitCount: Math.max(1, Number(row.visit_count) || 1),
              lastVisitedAt: chromiumSecondsToUnixMs(Number(row.last_visit_webkit_sec) || 0),
            };
            result.history.push(entry);
          }
        });
      } catch (error) {
        result.warnings.push(`Could not read history: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  if (selection.localStorage) {
    const levelDbDir = join(profilePath, 'Local Storage', 'leveldb');
    if (existsSync(levelDbDir)) {
      const domainSet = selection.domainFilter?.length ? selection.domainFilter.map((d) => d.toLowerCase().replace(/^\.+/, '')) : null;
      const extracted = readChromiumLocalStorageDirectory(levelDbDir, (origin) => {
        if (!domainSet) return true;
        try {
          const host = new URL(origin).hostname.toLowerCase();
          return domainSet.some((rule) => host === rule || host.endsWith(`.${rule}`));
        } catch {
          return false;
        }
      });
      result.localStorage = extracted.origins;
      result.warnings.push(...extracted.warnings);
    }
  }

  return result;
}
