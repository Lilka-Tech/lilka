import { existsSync } from 'node:fs';
import path from 'node:path';

/**
 * Resolves a compiled Electron companion script (preload, overlay preload, etc.)
 * whether the main process runs from `dist-electron/` or, in some dev setups,
 * from the TypeScript source directory next to it.
 */
export function resolveElectronCompanionScript(scriptBasename: string, mainDirname: string = __dirname): string {
  const searchDirs = [
    mainDirname,
    path.join(mainDirname, '..', 'dist-electron'),
    path.join(process.cwd(), 'src/client/lilka/dist-electron'),
    path.join(process.cwd(), 'dist-electron'),
  ];

  for (const dir of searchDirs) {
    const candidate = path.join(dir, scriptBasename);
    if (existsSync(candidate)) return candidate;
  }

  return path.join(mainDirname, scriptBasename);
}
