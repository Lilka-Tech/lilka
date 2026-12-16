import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { normalizeWorkBrowserUrl } from '../../features/projects/views/browser/normalizeWorkBrowserUrl';
import type { WorkBrowserTreeNode } from '../../features/projects/views/browser/workBrowserFavoritesStorage';
import type { BrowserImportSelection } from '../../features/projects/views/browser/workBrowserProfile.types';
import { type ExtractedBrowserData, type ExtractedCookie, emptyExtractedData } from './browser-import.types';
import { withSqliteSnapshot } from './sqlite-snapshot';

function mapFirefoxSameSite(raw: unknown): ExtractedCookie['sameSite'] {
  if (raw === 0) return 'no_restriction';
  if (raw === 1) return 'lax';
  if (raw === 2) return 'strict';
  return 'unspecified';
}

type FirefoxBookmarkRow = {
  id: number;
  type: number;
  parent: number;
  title: string | null;
  url: string | null;
  position: number;
};

function buildFirefoxBookmarkTree(rows: FirefoxBookmarkRow[]): WorkBrowserTreeNode[] {
  const byParent = new Map<number, FirefoxBookmarkRow[]>();
  for (const row of rows) {
    const list = byParent.get(row.parent) ?? [];
    list.push(row);
    byParent.set(row.parent, list);
  }
  for (const list of byParent.values()) {
    list.sort((a, b) => a.position - b.position);
  }

  const visit = (parentId: number, depth: number): WorkBrowserTreeNode[] => {
    if (depth > 16) return [];
    const children = byParent.get(parentId) ?? [];
    const nodes: WorkBrowserTreeNode[] = [];
    for (const row of children) {
      if (row.type === 1 && row.url) {
        const normalized = normalizeWorkBrowserUrl(row.url);
        if (!normalized) continue;
        nodes.push({
          kind: 'bookmark',
          id: randomUUID(),
          title: row.title?.trim() || normalized,
          url: normalized,
        });
      } else if (row.type === 2) {
        const sub = visit(row.id, depth + 1);
        if (sub.length === 0) continue;
        nodes.push({
          kind: 'folder',
          id: randomUUID(),
          title: row.title?.trim() || 'Firefox Folder',
          children: sub,
        });
      }
    }
    return nodes;
  };

  // Firefox root folder id is 1 (contains menu=2, toolbar=3, unfiled=5).
  return visit(1, 0);
}

export function extractFirefoxProfileData(profilePath: string, selection: BrowserImportSelection): ExtractedBrowserData {
  const result = emptyExtractedData('ready');

  if (selection.cookies) {
    const cookiesDb = join(profilePath, 'cookies.sqlite');
    if (existsSync(cookiesDb)) {
      try {
        withSqliteSnapshot(cookiesDb, (db) => {
          const rows = db.prepare(`SELECT host, name, value, path, expiry, isSecure, isHttpOnly, sameSite FROM moz_cookies`).all() as Array<{
            host: string;
            name: string;
            value: string;
            path: string;
            expiry: number;
            isSecure: number;
            isHttpOnly: number;
            sameSite: number;
          }>;
          const nowSeconds = Math.floor(Date.now() / 1000);
          for (const row of rows) {
            if (!row.host || !row.name) continue;
            const expiry = Number(row.expiry ?? 0);
            const expirationDate = Number.isFinite(expiry) && expiry > 0 ? expiry : undefined;
            if (!selection.includeExpiredCookies && expirationDate !== undefined && expirationDate < nowSeconds) continue;
            result.cookies.push({
              domain: row.host,
              name: row.name,
              value: row.value ?? '',
              path: row.path || '/',
              secure: Boolean(row.isSecure),
              httpOnly: Boolean(row.isHttpOnly),
              sameSite: mapFirefoxSameSite(row.sameSite),
              ...(expirationDate !== undefined ? { expirationDate } : {}),
            });
          }
        });
      } catch (error) {
        result.warnings.push(`Could not read Firefox cookies.sqlite: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  const placesDb = join(profilePath, 'places.sqlite');
  if ((selection.bookmarks || selection.history) && existsSync(placesDb)) {
    try {
      withSqliteSnapshot(placesDb, (db) => {
        if (selection.bookmarks) {
          const rows = db
            .prepare(
              `SELECT b.id, b.type, b.parent, b.title, p.url, b.position
               FROM moz_bookmarks b
               LEFT JOIN moz_places p ON b.fk = p.id
               WHERE b.type IN (1, 2)`,
            )
            .all() as FirefoxBookmarkRow[];
          result.bookmarks = buildFirefoxBookmarkTree(rows);
        }

        if (selection.history) {
          const rows = db
            .prepare(
              `SELECT url, title, visit_count, last_visit_date
               FROM moz_places
               WHERE (url LIKE 'http://%' OR url LIKE 'https://%') AND visit_count > 0
               ORDER BY last_visit_date DESC
               LIMIT 2000`,
            )
            .all() as Array<{ url: string; title: string | null; visit_count: number; last_visit_date: number | null }>;
          for (const row of rows) {
            const normalized = normalizeWorkBrowserUrl(row.url);
            if (!normalized) continue;
            const lastMs = row.last_visit_date ? Math.floor(Number(row.last_visit_date) / 1000) : Date.now();
            result.history.push({
              url: normalized,
              title: row.title?.trim() || normalized,
              visitCount: Math.max(1, Number(row.visit_count) || 1),
              lastVisitedAt: lastMs,
            });
          }
        }
      });
    } catch (error) {
      result.warnings.push(`Could not read Firefox places.sqlite: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (selection.localStorage) {
    result.warnings.push('Firefox LocalStorage import is not supported directly; cookies, bookmarks, and history were imported.');
  }

  return result;
}
