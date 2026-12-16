import { accessSync, constants, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import type { DetectedExternalBrowserProfile, DetectedExternalBrowserSource } from '../../features/projects/views/browser/workBrowserProfile.types';
import { listStoredWorkBrowserProfileIds } from '../work-browser-profile-store';
import { isPermissionDeniedError } from './sqlite-snapshot';

export type BrowserDetectorEnv = {
  platform?: NodeJS.Platform;
  homeDir?: string;
  localAppData?: string;
  appData?: string;
  dataDir?: string;
  excludeProjectId?: string;
};

function canReadFile(filePath: string): 'ok' | 'missing' | 'denied' {
  if (!existsSync(filePath)) return 'missing';
  try {
    accessSync(filePath, constants.R_OK);
    return 'ok';
  } catch (error) {
    return isPermissionDeniedError(error) ? 'denied' : 'missing';
  }
}

function readChromiumProfiles(userDataDir: string): DetectedExternalBrowserProfile[] {
  if (!existsSync(userDataDir)) return [];
  const infoCache = new Map<string, { name?: string; user_name?: string }>();
  const localStatePath = join(userDataDir, 'Local State');
  if (existsSync(localStatePath)) {
    try {
      const parsed = JSON.parse(readFileSync(localStatePath, 'utf8')) as {
        profile?: { info_cache?: Record<string, { name?: string; user_name?: string }> };
      };
      for (const [dirName, meta] of Object.entries(parsed.profile?.info_cache ?? {})) {
        infoCache.set(dirName, meta ?? {});
      }
    } catch {
      /* ignore malformed Local State */
    }
  }

  const profiles: DetectedExternalBrowserProfile[] = [];
  let entries: string[];
  try {
    entries = readdirSync(userDataDir);
  } catch {
    return [];
  }
  for (const dirName of entries) {
    if (dirName !== 'Default' && !/^Profile \d+$/.test(dirName)) continue;
    const fullPath = join(userDataDir, dirName);
    try {
      if (!statSync(fullPath).isDirectory()) continue;
    } catch {
      continue;
    }
    const hasBrowserArtifacts =
      existsSync(join(fullPath, 'Bookmarks')) ||
      existsSync(join(fullPath, 'Network', 'Cookies')) ||
      existsSync(join(fullPath, 'Cookies')) ||
      existsSync(join(fullPath, 'History'));
    if (!hasBrowserArtifacts) continue;

    const meta = infoCache.get(dirName);
    profiles.push({
      id: dirName,
      name: meta?.name?.trim() || dirName,
      path: fullPath,
      ...(meta?.user_name?.trim() ? { emailHint: meta.user_name.trim() } : {}),
      isDefault: dirName === 'Default',
    });
  }

  return profiles.sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)) || a.name.localeCompare(b.name));
}

function detectDia(platform: NodeJS.Platform, home: string): DetectedExternalBrowserSource {
  const candidates =
    platform === 'darwin' ? [join(home, 'Library', 'Application Support', 'Dia', 'User Data'), join(home, 'Library', 'Application Support', 'Dia')] : [];

  for (const root of candidates) {
    const profiles = readChromiumProfiles(root);
    if (profiles.length > 0) {
      return {
        browserId: 'dia',
        displayName: 'Dia',
        available: true,
        accessStatus: 'ready',
        keychainPromptExpected: platform === 'darwin',
        profiles,
      };
    }
  }

  return {
    browserId: 'dia',
    displayName: 'Dia',
    available: false,
    accessStatus: 'not_installed',
    profiles: [],
  };
}

function detectChrome(platform: NodeJS.Platform, home: string, localAppData?: string): DetectedExternalBrowserSource {
  const root =
    platform === 'darwin'
      ? join(home, 'Library', 'Application Support', 'Google', 'Chrome')
      : platform === 'win32'
        ? join(localAppData || join(home, 'AppData', 'Local'), 'Google', 'Chrome', 'User Data')
        : join(home, '.config', 'google-chrome');

  const profiles = readChromiumProfiles(root);
  return {
    browserId: 'chrome',
    displayName: 'Google Chrome',
    available: profiles.length > 0,
    accessStatus: profiles.length > 0 ? 'ready' : 'not_installed',
    keychainPromptExpected: platform === 'darwin',
    profiles,
  };
}

export function parseFirefoxProfilesIni(raw: string, firefoxRoot: string): DetectedExternalBrowserProfile[] {
  const profiles: DetectedExternalBrowserProfile[] = [];
  let current: { name?: string; path?: string; isRelative?: boolean; isDefault?: boolean } | null = null;

  const flush = () => {
    if (!current?.path) return;
    const resolvedPath = current.isRelative === false && isAbsolute(current.path) ? current.path : resolve(firefoxRoot, current.path);
    if (!existsSync(resolvedPath)) return;
    const hasArtifacts = existsSync(join(resolvedPath, 'cookies.sqlite')) || existsSync(join(resolvedPath, 'places.sqlite'));
    if (!hasArtifacts) return;
    profiles.push({
      id: current.path,
      name: current.name?.trim() || current.path,
      path: resolvedPath,
      isDefault: current.isDefault === true,
    });
  };

  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith(';') || line.startsWith('#')) continue;
    if (line.startsWith('[') && line.endsWith(']')) {
      flush();
      const section = line.slice(1, -1);
      current = section.startsWith('Profile') ? { isRelative: true } : null;
      continue;
    }
    if (!current) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim().toLowerCase();
    const value = line.slice(eq + 1).trim();
    if (key === 'name') current.name = value;
    else if (key === 'path') current.path = value;
    else if (key === 'isrelative') current.isRelative = value !== '0';
    else if (key === 'default') current.isDefault = value === '1';
  }
  flush();

  return profiles.sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)) || a.name.localeCompare(b.name));
}

function detectFirefox(platform: NodeJS.Platform, home: string, appData?: string): DetectedExternalBrowserSource {
  const root =
    platform === 'darwin'
      ? join(home, 'Library', 'Application Support', 'Firefox')
      : platform === 'win32'
        ? join(appData || join(home, 'AppData', 'Roaming'), 'Mozilla', 'Firefox')
        : join(home, '.mozilla', 'firefox');

  const iniPath = join(root, 'profiles.ini');
  if (!existsSync(iniPath)) {
    return {
      browserId: 'firefox',
      displayName: 'Mozilla Firefox',
      available: false,
      accessStatus: 'not_installed',
      profiles: [],
    };
  }

  try {
    const raw = readFileSync(iniPath, 'utf8');
    const profiles = parseFirefoxProfilesIni(raw, root);
    return {
      browserId: 'firefox',
      displayName: 'Mozilla Firefox',
      available: profiles.length > 0,
      accessStatus: profiles.length > 0 ? 'ready' : 'not_installed',
      profiles,
    };
  } catch {
    return {
      browserId: 'firefox',
      displayName: 'Mozilla Firefox',
      available: false,
      accessStatus: 'not_installed',
      profiles: [],
    };
  }
}

function detectSafari(platform: NodeJS.Platform, home: string): DetectedExternalBrowserSource {
  if (platform !== 'darwin') {
    return {
      browserId: 'safari',
      displayName: 'Safari',
      available: false,
      accessStatus: 'not_installed',
      profiles: [],
    };
  }

  const safariDir = join(home, 'Library', 'Safari');
  const bookmarksPath = join(safariDir, 'Bookmarks.plist');
  const cookiesPath = join(home, 'Library', 'Containers', 'com.apple.Safari', 'Data', 'Library', 'Cookies', 'Cookies.binarycookies');
  const historyPath = join(safariDir, 'History.db');

  const installed = existsSync('/Applications/Safari.app') || existsSync(safariDir) || existsSync(cookiesPath);
  if (!installed) {
    return {
      browserId: 'safari',
      displayName: 'Safari',
      available: false,
      accessStatus: 'not_installed',
      profiles: [],
    };
  }

  const states = [canReadFile(bookmarksPath), canReadFile(cookiesPath), canReadFile(historyPath)];
  const anyReadable = states.includes('ok');
  const anyDenied = states.includes('denied');

  if (!anyReadable && anyDenied) {
    return {
      browserId: 'safari',
      displayName: 'Safari',
      available: true,
      accessStatus: 'needs_full_disk_access',
      accessDetail: 'macOS requires Full Disk Access to read Safari bookmarks, history, and cookies.',
      profiles: [{ id: 'default', name: 'Safari (Default)', path: safariDir, isDefault: true }],
    };
  }

  const profiles: DetectedExternalBrowserProfile[] = [{ id: 'default', name: 'Safari (Default)', path: safariDir, isDefault: true }];
  return {
    browserId: 'safari',
    displayName: 'Safari',
    available: true,
    accessStatus: anyDenied ? 'needs_full_disk_access' : 'ready',
    ...(anyDenied ? { accessDetail: 'Some Safari files require Full Disk Access on macOS.' } : {}),
    profiles,
  };
}

function detectOtherLilkaProjects(env: BrowserDetectorEnv): DetectedExternalBrowserSource {
  const stored = listStoredWorkBrowserProfileIds(env.dataDir).filter((entry) => entry.projectId !== env.excludeProjectId);
  const profiles: DetectedExternalBrowserProfile[] = stored.map((entry) => ({
    id: entry.projectId,
    name: entry.label || entry.projectId,
    path: entry.projectId,
  }));

  return {
    browserId: 'lilka_project',
    displayName: 'Lilka Project',
    available: profiles.length > 0,
    accessStatus: profiles.length > 0 ? 'ready' : 'not_installed',
    profiles,
  };
}

export function detectExternalBrowsers(env: BrowserDetectorEnv = {}): DetectedExternalBrowserSource[] {
  const platform = env.platform ?? process.platform;
  const home = env.homeDir ?? homedir();
  const localAppData = env.localAppData ?? process.env.LOCALAPPDATA;
  const appData = env.appData ?? process.env.APPDATA;

  return [
    detectDia(platform, home),
    detectChrome(platform, home, localAppData),
    detectFirefox(platform, home, appData),
    detectSafari(platform, home),
    detectOtherLilkaProjects(env),
  ];
}
