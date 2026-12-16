import { existsSync } from 'node:fs';
import path from 'node:path';

function resolveRuntimeEntryDir(argv1: string | undefined = process.argv[1]): string | null {
  const requireMainFilename = typeof require !== 'undefined' ? require.main?.filename : undefined;
  const candidate = requireMainFilename || (argv1 && /\.(?:c|m)?js$/i.test(argv1) ? path.resolve(argv1) : undefined);
  return candidate ? path.dirname(candidate) : null;
}

/**
 * Resolves a compiled Electron companion script (preload, overlay preload, etc.)
 * whether the main process runs from `dist-electron/`, `dist-electron-dev/`
 * (where `bun build` statically inlines `__dirname` to the TypeScript source
 * folder), or directly next to the runtime entrypoint.
 */
export function resolveElectronCompanionScript(scriptBasename: string, mainDirname?: string, runtimeEntryDir?: string | null): string {
  const baseDir = mainDirname ?? __dirname;
  const entryDir = mainDirname !== undefined ? (runtimeEntryDir ?? null) : runtimeEntryDir !== undefined ? runtimeEntryDir : resolveRuntimeEntryDir();
  const searchDirs = [
    ...(entryDir ? [entryDir] : []),
    baseDir,
    path.join(baseDir, '..', 'dist-electron-dev'),
    path.join(baseDir, '..', 'dist-electron'),
    path.join(process.cwd(), 'src/client/lilka/dist-electron-dev'),
    path.join(process.cwd(), 'src/client/lilka/dist-electron'),
    path.join(process.cwd(), 'dist-electron-dev'),
    path.join(process.cwd(), 'dist-electron'),
  ];

  for (const dir of searchDirs) {
    const candidate = path.join(dir, scriptBasename);
    if (existsSync(candidate)) return candidate;
  }

  return path.join(entryDir ?? baseDir, scriptBasename);
}
