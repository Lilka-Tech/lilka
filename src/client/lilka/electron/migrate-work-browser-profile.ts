import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { app, session } from 'electron';
import {
  getLegacyWorkBrowserPartition,
  getWorkBrowserPartition,
} from '../features/projects/views/browser/workBrowserPartition';

const MIGRATIONS_FILE = 'lilka-work-browser-profile-migrations.json';

type MigrationManifest = Record<string, true>;

function migrationsFilePath(): string {
  return join(app.getPath('userData'), MIGRATIONS_FILE);
}

function readMigrationManifest(): MigrationManifest {
  try {
    const path = migrationsFilePath();
    if (!existsSync(path)) return {};
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return Object.fromEntries(Object.entries(parsed).filter(([, value]) => value === true)) as MigrationManifest;
  } catch {
    return {};
  }
}

function markProjectMigrated(projectId: string): void {
  const manifest = readMigrationManifest();
  manifest[projectId] = true;
  writeFileSync(migrationsFilePath(), JSON.stringify(manifest));
}

function directoryHasEntries(path: string): boolean {
  if (!existsSync(path)) return false;
  try {
    return readdirSync(path).length > 0;
  } catch {
    return false;
  }
}

/**
 * One-time migration from early test partitions (`persist:lilka-browser-{projectId}`)
 * to the canonical work browser profile (`persist:lilka-project-browser:{projectId}`).
 */
export async function ensureWorkBrowserProfileMigrated(projectId: string): Promise<{ migrated: boolean }> {
  const scopedProjectId = projectId.trim();
  if (!scopedProjectId) return { migrated: false };

  if (readMigrationManifest()[scopedProjectId]) return { migrated: false };

  const legacyPartition = getLegacyWorkBrowserPartition(scopedProjectId);
  const canonicalPartition = getWorkBrowserPartition(scopedProjectId);

  const legacySession = session.fromPartition(legacyPartition);
  const canonicalSession = session.fromPartition(canonicalPartition);

  let migrated = false;

  const legacyCookies = await legacySession.cookies.get({});
  if (legacyCookies.length > 0) {
    for (const cookie of legacyCookies) {
      if (!cookie.name || cookie.value === undefined || !cookie.domain) continue;
      const cleanDomain = cookie.domain.startsWith('.') ? cookie.domain.slice(1) : cookie.domain;
      const protocol = cookie.secure ? 'https' : 'http';
      const cookiePath = cookie.path && cookie.path.length > 0 ? cookie.path : '/';
      try {
        await canonicalSession.cookies.set({
          url: `${protocol}://${cleanDomain}${cookiePath}`,
          name: cookie.name,
          value: cookie.value,
          domain: cookie.domain,
          path: cookiePath,
          secure: cookie.secure,
          httpOnly: cookie.httpOnly,
          expirationDate: cookie.expirationDate,
          sameSite: cookie.sameSite,
        });
        migrated = true;
      } catch {
        /* skip cookies that cannot be replayed */
      }
    }
  }

  const legacyPath = legacySession.storagePath;
  const canonicalPath = canonicalSession.storagePath;
  if (legacyPath && canonicalPath && legacyPath !== canonicalPath && directoryHasEntries(legacyPath) && !directoryHasEntries(canonicalPath)) {
    mkdirSync(dirname(canonicalPath), { recursive: true });
    cpSync(legacyPath, canonicalPath, { recursive: true });
    migrated = true;
  }

  if (migrated) {
    await legacySession.clearStorageData();
    await legacySession.clearCache();
  }

  markProjectMigrated(scopedProjectId);
  return { migrated };
}
