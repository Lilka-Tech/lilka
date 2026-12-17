import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface UnsignedMacInstallInput {
  readonly zipPath: string;
  readonly appBundlePath: string;
  readonly pid: number;
  readonly onQuit: () => void;
  readonly log?: (message: string, details?: Record<string, unknown>) => void;
}

const STATIC_SWAP_SCRIPT = [
  'set -eu',
  'PID="$1"',
  'EXTRACTED="$2"',
  'TARGET="$3"',
  'BACKUP="$4"',
  'STAGING="$5"',
  'WAITED=0',
  'while kill -0 "$PID" 2>/dev/null && [ "$WAITED" -lt 120 ]; do',
  '  sleep 0.25',
  '  WAITED=$((WAITED + 1))',
  'done',
  'rm -rf "$BACKUP"',
  'if [ -d "$TARGET" ]; then mv "$TARGET" "$BACKUP"; fi',
  'if mv "$EXTRACTED" "$TARGET"; then',
  '  xattr -dr com.apple.quarantine "$TARGET" >/dev/null 2>&1 || true',
  '  rm -rf "$BACKUP" "$STAGING"',
  '  open -n "$TARGET" >/dev/null 2>&1 || true',
  'else',
  '  if [ -d "$BACKUP" ] && [ ! -d "$TARGET" ]; then mv "$BACKUP" "$TARGET"; fi',
  '  rm -rf "$STAGING"',
  '  exit 1',
  'fi',
].join('\n');

export function resolveMacAppBundlePath(execPath: string = process.execPath): string | null {
  let current = path.resolve(execPath);
  while (true) {
    if (current.endsWith('.app')) return current;
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

export function hasSignedMacDeveloperId(
  appBundlePath: string,
  inspectCodesign: (target: string) => { status: number | null; stderr: string } = (target) => {
    const res = spawnSync('/usr/bin/codesign', ['-dv', target], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { status: res.status, stderr: `${res.stdout ?? ''}\n${res.stderr ?? ''}` };
  },
): boolean {
  const result = inspectCodesign(appBundlePath);
  if (result.status !== 0) return false;
  if (/Signature=adhoc/i.test(result.stderr)) return false;
  const teamMatch = /TeamIdentifier=(.+)/i.exec(result.stderr);
  if (!teamMatch) return false;
  const team = teamMatch[1]?.trim().toLowerCase() ?? '';
  return team.length > 0 && team !== 'not set';
}

export function buildMacSwapArgs(input: {
  readonly pid: number;
  readonly extractedAppPath: string;
  readonly targetAppPath: string;
  readonly stagingDir: string;
}): readonly string[] {
  const backupPath = path.join(path.dirname(input.targetAppPath), `.${path.basename(input.targetAppPath)}.backup-${Math.trunc(input.pid)}`);
  return [
    '-c',
    STATIC_SWAP_SCRIPT,
    'lilka-mac-updater',
    String(Math.trunc(input.pid)),
    input.extractedAppPath,
    input.targetAppPath,
    backupPath,
    input.stagingDir,
  ];
}

function findExtractedAppBundle(extractDir: string): string | null {
  const entries = readdirSync(extractDir);
  const appEntry = entries.find((entry) => entry.endsWith('.app'));
  if (!appEntry) return null;
  const appPath = path.join(extractDir, appEntry);
  return existsSync(path.join(appPath, 'Contents', 'Info.plist')) ? appPath : null;
}

function extractVerifiedBundle(zipPath: string, extractDir: string): string {
  execFileSync('/usr/bin/ditto', ['-xk', zipPath, extractDir], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const appPath = findExtractedAppBundle(extractDir);
  if (!appPath) throw new Error('Extracted update package does not contain a valid macOS .app bundle.');
  return appPath;
}

/**
 * Atomically installs an already SHA-512-verified macOS `.zip` update on
 * unsigned/ad-hoc builds where Apple Squirrel.Mac refuses ad-hoc signatures.
 */
export function installUnsignedMacUpdate(input: UnsignedMacInstallInput): boolean {
  if (!input.zipPath.endsWith('.zip') || !existsSync(input.zipPath)) {
    throw new Error('Downloaded update package is missing.');
  }
  if (!input.appBundlePath.endsWith('.app') || !existsSync(input.appBundlePath)) {
    throw new Error('Current macOS application bundle path could not be resolved.');
  }
  accessSync(path.dirname(input.appBundlePath), constants.W_OK);

  const stagingDir = mkdtempSync(path.join(os.tmpdir(), 'lilka-mac-update-'));
  const extractDir = path.join(stagingDir, 'extracted');
  try {
    const extractedAppPath = extractVerifiedBundle(input.zipPath, extractDir);
    const swapArgs = buildMacSwapArgs({ pid: input.pid, extractedAppPath, targetAppPath: input.appBundlePath, stagingDir });
    const child = spawn('/bin/sh', [...swapArgs], { detached: true, stdio: 'ignore' });
    child.unref();
    input.log?.('auto-update-unsigned-mac-swap-scheduled', { target: input.appBundlePath });
    input.onQuit();
    return true;
  } catch (error) {
    rmSync(stagingDir, { recursive: true, force: true });
    throw error;
  }
}
