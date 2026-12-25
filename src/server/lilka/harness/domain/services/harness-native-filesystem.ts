import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, resolve } from 'node:path';

interface NativeFilesystem {
  harnessIo(root: string, relative: string, operation: string, content: string, immutable: boolean, temporary: string): Promise<string>;
  tryPortableLock(root: string, name: string): { release(): void } | null;
}
export interface HarnessDirectoryEntry {
  name: string;
  directory: boolean;
  file: boolean;
  symbolic: boolean;
}
let native: NativeFilesystem | undefined;

export function tryPortableNativeLock(root: string, name: string): { release(): void } | null {
  return loadNativeFilesystem().tryPortableLock(root, name);
}

function loadNativeFilesystem(): NativeFilesystem {
  if (!native) {
    const candidates = harnessNativeCandidates(process.execPath, __dirname, (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath);
    const binary = candidates.find(existsSync);
    if (!binary) throw new Error('Harness filesystem protection is missing. Run bun run build:harness-fs or reinstall the desktop application.');
    native = createRequire(resolve(__dirname, 'package.json'))(binary) as NativeFilesystem;
  }
  return native;
}

export function harnessNativeCandidates(
  execPath: string,
  moduleDirectory: string,
  resourcesPath?: string,
  envOverride = process.env.LILKA_HARNESS_FS_PATH,
): string[] {
  const overridePath = envOverride?.trim();
  return [
    ...(overridePath ? [resolve(overridePath)] : []),
    ...(resourcesPath ? [resolve(resourcesPath, 'runtime/native/harness-fs.node')] : []),
    resolve(dirname(execPath), '../native/harness-fs.node'),
    resolve(moduleDirectory, '../../../../../../output/native/harness-fs/harness-fs.node'),
  ];
}

/** Fail closed if the packaged directory-relative filesystem is unavailable. */
export async function harnessFilesystemIo<T>(
  root: string,
  relative: string,
  operation:
    | 'privateHistoryRemove'
    | 'privateHistoryWrite'
    | 'privateHistoryUsage'
    | 'read'
    | 'readBounded'
    | 'readBinaryBounded'
    | 'readOperationalSqliteSnapshot'
    | 'replaceOperationalSqliteSnapshot'
    | 'write'
    | 'replaceChecked'
    | 'remove'
    | 'list'
    | 'listBounded'
    | 'mkdir'
    | 'ensureRoot'
    | 'ensurePrivateRoot'
    | 'git'
    | 'stat'
    | 'appendIgnore',
  content = '',
  immutable = false,
): Promise<T> {
  const native = loadNativeFilesystem();
  const temporary = `${basename(relative)}.${process.pid}-${crypto.randomUUID()}.tmp`;
  const result = JSON.parse(await native.harnessIo(root, relative, operation, content, immutable, temporary)) as { value: T; error?: string; code?: string };
  if (operation === 'remove' && result.code === 'ENOENT') return undefined as T;
  if (result.error) throw Object.assign(new Error(`${result.code}: ${result.error}`), { code: result.code });
  return result.value;
}

/** Restricted Git operations run inside the directory captured by the native module. */
export function harnessGit(root: string, args: string[]): Promise<string> {
  return harnessFilesystemIo<string>(root, 'root', 'git', JSON.stringify(args));
}
