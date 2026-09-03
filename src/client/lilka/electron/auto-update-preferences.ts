import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AutoUpdatePreferences } from '../types/electron';

export const DEFAULT_AUTO_UPDATE_PREFERENCES: AutoUpdatePreferences = {
  checkAutomatically: true,
  downloadAutomatically: true,
  installOnlyOnExplicitRestart: true,
};

export class AutoUpdatePreferencesStore {
  private readonly path: string;

  constructor(userDataPath: string) {
    this.path = join(userDataPath, 'desktop-preferences.json');
  }

  read(): AutoUpdatePreferences {
    if (!existsSync(this.path)) return { ...DEFAULT_AUTO_UPDATE_PREFERENCES };
    try {
      const value = JSON.parse(readFileSync(this.path, 'utf8')) as Partial<AutoUpdatePreferences>;
      return {
        checkAutomatically: value.checkAutomatically ?? true,
        downloadAutomatically: value.downloadAutomatically ?? true,
        installOnlyOnExplicitRestart: true,
      };
    } catch {
      return { ...DEFAULT_AUTO_UPDATE_PREFERENCES };
    }
  }

  write(patch: Partial<AutoUpdatePreferences>): AutoUpdatePreferences {
    const next = { ...this.read(), ...patch, installOnlyOnExplicitRestart: true as const };
    const temporaryPath = `${this.path}.tmp`;
    writeFileSync(temporaryPath, JSON.stringify(next, null, 2), { mode: 0o600 });
    renameSync(temporaryPath, this.path);
    return next;
  }
}
