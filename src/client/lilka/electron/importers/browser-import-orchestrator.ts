import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import type { Session } from 'electron';
import type {
  BrowserFileImportKind,
  BrowserImportPreview,
  BrowserImportResult,
  BrowserImportSelection,
  WorkBrowserImportSourceId,
} from '../../features/projects/views/browser/workBrowserProfile.types';
import {
  listWorkBrowserHistory,
  matchesDomainRule,
  mergeWorkBrowserHistory,
  normalizeDomainRule,
  readPendingLocalStorageSeeds,
  readWorkBrowserProfileConfig,
  recordWorkBrowserProfileLastImport,
  savePendingLocalStorageSeeds,
  updateWorkBrowserProfileConfig,
} from '../work-browser-profile-store';
import { getConfiguredWorkBrowserSession } from '../work-browser-session';
import { detectExternalBrowsers } from './browser-detector';
import { countBookmarkLeaves, type ExtractedBrowserData, type ExtractedCookie, emptyExtractedData } from './browser-import.types';
import { extractChromiumProfileData } from './chromium-importer';
import { extractBrowserDataFromFile } from './file-importer';
import { extractFirefoxProfileData } from './firefox-importer';
import { extractSafariProfileData } from './safari-importer';

function normalizeDomainFilter(domains?: string[]): string[] {
  if (!domains || domains.length === 0) return [];
  const normalized = new Set<string>();
  for (const domain of domains) {
    const clean = normalizeDomainRule(domain);
    if (clean) normalized.add(clean);
  }
  return [...normalized];
}

function cookieMatchesFilter(cookieDomain: string, filter: string[]): boolean {
  if (filter.length === 0) return true;
  const host = cookieDomain.toLowerCase().replace(/^\.+/, '');
  return filter.some((rule) => matchesDomainRule(host, rule));
}

function originMatchesFilter(origin: string, filter: string[]): boolean {
  if (filter.length === 0) return true;
  try {
    const host = new URL(origin).hostname.toLowerCase();
    return filter.some((rule) => matchesDomainRule(host, rule));
  } catch {
    return false;
  }
}

export async function injectExtractedCookiesIntoSession(targetSession: Session, cookies: ExtractedCookie[]): Promise<{ imported: number; skipped: number }> {
  let imported = 0;
  let skipped = 0;
  for (const cookie of cookies) {
    const domain = cookie.domain.trim();
    if (!domain || !cookie.name.trim()) {
      skipped += 1;
      continue;
    }
    const cleanDomain = domain.startsWith('.') ? domain.slice(1) : domain;
    const protocol = cookie.secure ? 'https' : 'http';
    const path = cookie.path && cookie.path.startsWith('/') ? cookie.path : '/';
    const url = `${protocol}://${cleanDomain}${path}`;
    try {
      await targetSession.cookies.set({
        url,
        name: cookie.name,
        value: cookie.value,
        domain: domain.startsWith('.') ? domain : undefined,
        path,
        secure: cookie.secure,
        httpOnly: cookie.httpOnly,
        ...(cookie.sameSite ? { sameSite: cookie.sameSite } : {}),
        ...(typeof cookie.expirationDate === 'number' && cookie.expirationDate > 0 ? { expirationDate: cookie.expirationDate } : {}),
      });
      imported += 1;
    } catch {
      skipped += 1;
    }
  }
  if (imported > 0 && typeof targetSession.cookies.flushStore === 'function') {
    await targetSession.cookies.flushStore().catch(() => undefined);
  }
  return { imported, skipped };
}

async function extractFromLilkaProject(sourceProjectId: string, selection: BrowserImportSelection): Promise<ExtractedBrowserData> {
  const result = emptyExtractedData('ready');
  if (selection.cookies) {
    const sourceSession = getConfiguredWorkBrowserSession(sourceProjectId);
    const cookies = await sourceSession.cookies.get({});
    for (const cookie of cookies) {
      if (!cookie.domain || !cookie.name) continue;
      result.cookies.push({
        domain: cookie.domain,
        name: cookie.name,
        value: cookie.value,
        path: cookie.path || '/',
        secure: Boolean(cookie.secure),
        httpOnly: Boolean(cookie.httpOnly),
        sameSite: cookie.sameSite,
        ...(cookie.expirationDate ? { expirationDate: cookie.expirationDate } : {}),
      });
    }
  }
  if (selection.history) {
    result.history = listWorkBrowserHistory(sourceProjectId, undefined, 2000);
  }
  if (selection.localStorage) {
    const pending = readPendingLocalStorageSeeds(sourceProjectId);
    result.localStorage = pending.map((seed) => ({ origin: seed.origin, entries: { ...seed.entries } }));
  }
  return result;
}

async function extractBySource(
  browserId: Exclude<WorkBrowserImportSourceId, 'file'>,
  profileId: string,
  selection: BrowserImportSelection,
  options: { skipCookieDecryption?: boolean } = {},
): Promise<{ profileName: string; displayName: string; data: ExtractedBrowserData }> {
  const detected = detectExternalBrowsers();
  const source = detected.find((entry) => entry.browserId === browserId);
  if (!source) {
    return {
      profileName: profileId,
      displayName: browserId,
      data: emptyExtractedData('error', [`Browser source "${browserId}" is not supported.`]),
    };
  }
  const profile = source.profiles.find((entry) => entry.id === profileId) ?? source.profiles[0];
  if (!profile) {
    return {
      profileName: profileId,
      displayName: source.displayName,
      data: emptyExtractedData('error', [`Profile "${profileId}" was not found for ${source.displayName}.`]),
    };
  }

  if (browserId === 'chrome' || browserId === 'dia') {
    const data = await extractChromiumProfileData(profile.path, browserId, selection, {
      profileName: profile.name,
      skipCookieDecryption: options.skipCookieDecryption,
      skipPinnedTabsAutomation: options.skipCookieDecryption,
    });
    return { profileName: profile.name, displayName: source.displayName, data };
  }
  if (browserId === 'firefox') {
    const data = extractFirefoxProfileData(profile.path, selection);
    return { profileName: profile.name, displayName: source.displayName, data };
  }
  if (browserId === 'safari') {
    const data = await extractSafariProfileData(selection);
    return { profileName: profile.name, displayName: source.displayName, data };
  }
  const data = await extractFromLilkaProject(profile.id, selection);
  return { profileName: profile.name, displayName: source.displayName, data };
}

export async function previewExternalBrowserImport(
  browserId: Exclude<WorkBrowserImportSourceId, 'file'>,
  profileId: string,
  selection: BrowserImportSelection,
): Promise<BrowserImportPreview> {
  // Preview avoids triggering macOS Keychain prompts until the user confirms the import.
  const { profileName, data } = await extractBySource(browserId, profileId, selection, { skipCookieDecryption: true });
  const domainMap = new Map<string, { cookies: number; localStorageKeys: number }>();

  for (const cookie of data.cookies) {
    const host = cookie.domain.toLowerCase().replace(/^\.+/, '');
    if (!host) continue;
    const entry = domainMap.get(host) ?? { cookies: 0, localStorageKeys: 0 };
    entry.cookies += 1;
    domainMap.set(host, entry);
  }
  for (const originEntry of data.localStorage) {
    try {
      const host = new URL(originEntry.origin).hostname.toLowerCase();
      const entry = domainMap.get(host) ?? { cookies: 0, localStorageKeys: 0 };
      entry.localStorageKeys += Object.keys(originEntry.entries).length;
      domainMap.set(host, entry);
    } catch {
      /* skip invalid origin */
    }
  }

  const domains = [...domainMap.entries()]
    .map(([domain, counts]) => ({ domain, cookies: counts.cookies, localStorageKeys: counts.localStorageKeys }))
    .sort((a, b) => b.cookies + b.localStorageKeys - (a.cookies + a.localStorageKeys) || a.domain.localeCompare(b.domain));

  return {
    browserId,
    profileId,
    profileName,
    cookieCount: data.cookies.length,
    bookmarkCount: countBookmarkLeaves(data.bookmarks),
    historyCount: data.history.length,
    localStorageOriginCount: data.localStorage.length,
    domains,
    warnings: data.warnings,
    accessStatus: data.accessStatus,
  };
}

async function applyExtractedDataToProject(
  projectId: string,
  source: WorkBrowserImportSourceId,
  sourceLabel: string,
  profileId: string,
  profileName: string,
  data: ExtractedBrowserData,
  selection: BrowserImportSelection,
): Promise<BrowserImportResult> {
  const filter = normalizeDomainFilter(selection.domainFilter);
  const filteredCookies = selection.cookies ? data.cookies.filter((cookie) => cookieMatchesFilter(cookie.domain, filter)) : [];
  const filteredStorage = selection.localStorage ? data.localStorage.filter((entry) => originMatchesFilter(entry.origin, filter)) : [];

  const targetSession = getConfiguredWorkBrowserSession(projectId);
  const cookieStats = filteredCookies.length > 0 ? await injectExtractedCookiesIntoSession(targetSession, filteredCookies) : { imported: 0, skipped: 0 };
  const importedHistory = selection.history ? mergeWorkBrowserHistory(projectId, data.history) : 0;
  const importedLocalStorageOrigins =
    filteredStorage.length > 0
      ? savePendingLocalStorageSeeds(
          projectId,
          filteredStorage.map((entry) => ({
            origin: entry.origin,
            entries: entry.entries,
            importedAt: new Date().toISOString(),
          })),
        )
      : 0;
  const importedBookmarks = selection.bookmarks ? countBookmarkLeaves(data.bookmarks) : 0;

  if (source === 'lilka_project') {
    const sourceConfig = readWorkBrowserProfileConfig(profileId);
    if (sourceConfig.homeUrl && !readWorkBrowserProfileConfig(projectId).homeUrl) {
      updateWorkBrowserProfileConfig(projectId, { homeUrl: sourceConfig.homeUrl });
    }
  }

  recordWorkBrowserProfileLastImport(projectId, {
    source,
    sourceLabel,
    profileName,
    importedAt: new Date().toISOString(),
    cookies: cookieStats.imported,
    bookmarks: importedBookmarks,
    history: importedHistory,
    localStorageOrigins: importedLocalStorageOrigins,
  });

  return {
    ok: data.accessStatus !== 'error',
    source,
    profileName,
    importedCookies: cookieStats.imported,
    skippedCookies: cookieStats.skipped,
    importedBookmarks,
    importedHistory,
    importedLocalStorageOrigins,
    bookmarksTree: selection.bookmarks ? data.bookmarks : [],
    warnings: data.warnings,
    accessStatus: data.accessStatus,
  };
}

export async function executeExternalBrowserImport(
  projectId: string,
  browserId: Exclude<WorkBrowserImportSourceId, 'file'>,
  profileId: string,
  selection: BrowserImportSelection,
): Promise<BrowserImportResult> {
  const { profileName, displayName, data } = await extractBySource(browserId, profileId, selection, { skipCookieDecryption: false });
  return applyExtractedDataToProject(projectId, browserId, displayName, profileId, profileName, data, selection);
}

export async function executeFileBrowserImport(
  projectId: string,
  filePath: string,
  kind: BrowserFileImportKind = 'auto',
  domainFilter?: string[],
): Promise<BrowserImportResult> {
  const content = readFileSync(filePath, 'utf8');
  const fileName = basename(filePath);
  const data = extractBrowserDataFromFile(fileName, content, kind);
  return applyExtractedDataToProject(projectId, 'file', 'File', fileName, fileName, data, {
    cookies: true,
    bookmarks: true,
    history: false,
    localStorage: true,
    domainFilter,
    includeExpiredCookies: false,
  });
}
