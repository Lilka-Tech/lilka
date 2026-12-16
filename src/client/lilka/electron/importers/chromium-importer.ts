import { execFile } from 'node:child_process';
import { createDecipheriv, createHash, pbkdf2Sync, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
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
      const converted = convertChromiumBookmarkNode(rootNode);
      if (converted) out.push(converted);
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
    keychainResolver?: ChromiumKeychainResolver;
    skipCookieDecryption?: boolean;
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
