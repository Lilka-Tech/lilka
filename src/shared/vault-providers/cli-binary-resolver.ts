import { accessSync, constants, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';

function isExecutableFile(candidate: string): boolean {
  try {
    if (!existsSync(candidate)) return false;
    if (process.platform === 'win32') return true;
    accessSync(candidate, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function canonicalSearchDirs(extraPaths: string[] = []): string[] {
  const envDirs = (process.env.PATH ?? '').split(delimiter).filter(Boolean);
  const home = homedir();
  const osDirs =
    process.platform === 'win32'
      ? [
          process.env.ProgramFiles ? join(process.env.ProgramFiles, '1Password CLI') : '',
          process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links') : '',
          join(home, 'AppData', 'Local', 'Programs', '1Password CLI'),
        ].filter(Boolean)
      : ['/opt/homebrew/bin', '/usr/local/bin', join(home, '.local', 'bin'), '/usr/bin', '/bin'];

  return [...new Set([...envDirs, ...osDirs, ...extraPaths])];
}

/**
 * Resolves a CLI binary without relying on a shell. Checks explicit path first,
 * then `PATH`, then canonical OS install directories (essential for packaged macOS `.dmg`
 * apps whose inherited `PATH` omits Homebrew).
 */
export function resolveCliBinary(binaryName: string, explicitPath?: string, extraPaths: string[] = []): string | null {
  const trimmedExplicit = explicitPath?.trim();
  if (trimmedExplicit) {
    return isExecutableFile(trimmedExplicit) ? trimmedExplicit : null;
  }

  const fileNames = process.platform === 'win32' && !binaryName.toLowerCase().endsWith('.exe') ? [`${binaryName}.exe`, binaryName] : [binaryName];

  for (const dir of canonicalSearchDirs(extraPaths)) {
    for (const fileName of fileNames) {
      const candidate = join(dir, fileName);
      if (isExecutableFile(candidate)) return candidate;
    }
  }
  return null;
}
