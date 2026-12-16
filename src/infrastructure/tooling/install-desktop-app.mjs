import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_MAC_INSTALL_TARGET = '/Applications/Lilka.app';

export function parseInstallArgs(argv = process.argv.slice(2), env = process.env) {
  const mode = argv[0];
  if (mode !== 'dev' && mode !== 'main') {
    throw new Error(`Expected install mode "dev" or "main", received "${mode ?? ''}"`);
  }
  const dryRun = argv.includes('--dry-run');
  const targetPath = path.resolve(env.LILKA_INSTALL_TARGET?.trim() || DEFAULT_MAC_INSTALL_TARGET);
  return { mode, dryRun, targetPath };
}

export function resolveBuiltAppCandidates(buildRoot, arch = process.arch) {
  const outDir = path.join(buildRoot, 'dist-electron-out');
  const dirs = arch === 'arm64' ? ['mac-arm64', 'mac'] : ['mac', 'mac-x64'];
  return dirs.map((dir) => path.join(outDir, dir, 'Lilka.app'));
}

export function findBuiltApp(buildRoot, arch = process.arch) {
  const candidates = resolveBuiltAppCandidates(buildRoot, arch);
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) {
    throw new Error(`Built Lilka.app not found. Checked: ${candidates.join(', ')}`);
  }
  return found;
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    stdio: 'inherit',
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`Command failed (${result.status ?? 'unknown'}): ${command} ${args.join(' ')}`);
  }
  return result;
}

function capture(command, args, cwd) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const details = (result.stderr || result.stdout || '').trim();
    throw new Error(`Command failed: ${command} ${args.join(' ')}${details ? `\n${details}` : ''}`);
  }
  return (result.stdout || '').trim();
}

function quitInstalledMacApp(targetPath) {
  spawnSync('osascript', ['-e', 'tell application id "com.lilka.app" to quit'], { stdio: 'ignore' });
  const executablePath = path.join(targetPath, 'Contents', 'MacOS', 'Lilka');
  spawnSync('pkill', ['-f', executablePath], { stdio: 'ignore' });
}

function installMacAppBundle(builtApp, targetPath) {
  quitInstalledMacApp(targetPath);
  const parentDir = path.dirname(targetPath);
  const stagingPath = path.join(parentDir, `.${path.basename(targetPath)}.staging-${process.pid}`);
  const backupPath = path.join(parentDir, `.${path.basename(targetPath)}.backup-${process.pid}`);
  rmSync(stagingPath, { recursive: true, force: true });
  rmSync(backupPath, { recursive: true, force: true });
  try {
    console.log(`[install] copying ${builtApp} -> ${targetPath}`);
    run('ditto', [builtApp, stagingPath]);
    const hadExisting = existsSync(targetPath);
    if (hadExisting) renameSync(targetPath, backupPath);
    try {
      renameSync(stagingPath, targetPath);
    } catch (error) {
      if (hadExisting && existsSync(backupPath) && !existsSync(targetPath)) {
        renameSync(backupPath, targetPath);
      }
      throw error;
    }
    rmSync(backupPath, { recursive: true, force: true });
  } finally {
    rmSync(stagingPath, { recursive: true, force: true });
  }
}

function buildDesktopApp(buildRoot) {
  console.log(`[install] building desktop runtime in ${buildRoot}`);
  run('bun', ['run', 'build:desktop-runtime'], { cwd: buildRoot });

  console.log('[install] building Electron renderer and main bundle');
  run('bunx', ['vite', 'build', '--config', 'src/client/lilka/vite.config.ts'], {
    cwd: buildRoot,
    env: { ...process.env, ELECTRON: 'true' },
  });

  console.log('[install] packaging local macOS .app bundle (unsigned/unnotarized local build)');
  run('bunx', ['electron-builder', '--config', 'src/infrastructure/repo/configs/electron-builder.yml', '--dir', '-c.mac.notarize=false'], {
    cwd: buildRoot,
    env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' },
  });

  return findBuiltApp(buildRoot);
}

export function installDesktopApp({ mode, dryRun, targetPath }, repoRoot = process.cwd()) {
  if (process.platform !== 'darwin') {
    throw new Error(`Local desktop app installation is currently supported on macOS (received ${process.platform}).`);
  }

  if (mode === 'dev') {
    const head = capture('git', ['rev-parse', '--short', 'HEAD'], repoRoot);
    console.log(`[install:dev] source=${repoRoot} (HEAD ${head}) -> ${targetPath}`);
    if (dryRun) return { mode, source: repoRoot, targetPath, dryRun: true };
    const builtApp = buildDesktopApp(repoRoot);
    installMacAppBundle(builtApp, targetPath);
    console.log(`[install:dev] installed Lilka to ${targetPath} (open with: open -a Lilka)`);
    return { mode, source: repoRoot, targetPath, builtApp };
  }

  const mainCommit = capture('git', ['rev-parse', '--verify', 'main'], repoRoot);
  const shortCommit = mainCommit.slice(0, 8);
  console.log(`[install:main] local main=${shortCommit} -> ${targetPath}`);
  if (dryRun) return { mode, commit: mainCommit, targetPath, dryRun: true };

  const worktreeBase = mkdtempSync(path.join(tmpdir(), 'lilka-install-main-'));
  const worktreeDir = path.join(worktreeBase, 'repo');
  try {
    console.log(`[install:main] creating temporary worktree at ${worktreeDir}`);
    run('git', ['worktree', 'add', '--detach', worktreeDir, mainCommit], { cwd: repoRoot });

    console.log('[install:main] installing dependencies in worktree');
    run('bun', ['install', '--frozen-lockfile'], { cwd: worktreeDir });

    const builtApp = buildDesktopApp(worktreeDir);
    installMacAppBundle(builtApp, targetPath);
    console.log(`[install:main] installed Lilka from local main (${shortCommit}) to ${targetPath} (open with: open -a Lilka)`);
    return { mode, commit: mainCommit, targetPath, builtApp };
  } finally {
    console.log('[install:main] cleaning temporary worktree');
    spawnSync('git', ['worktree', 'remove', '--force', worktreeDir], { cwd: repoRoot, stdio: 'ignore' });
    rmSync(worktreeBase, { recursive: true, force: true });
  }
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  try {
    const options = parseInstallArgs();
    installDesktopApp(options);
  } catch (error) {
    console.error(`[install] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
