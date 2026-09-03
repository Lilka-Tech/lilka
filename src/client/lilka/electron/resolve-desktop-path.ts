import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import path from 'node:path';

/**
 * Why this exists
 * ---------------
 * When the packaged desktop app is launched from the macOS Finder/Dock (or a
 * Linux desktop launcher) it does NOT inherit the user's login-shell PATH. GUI
 * processes start with a minimal PATH (typically `/usr/bin:/bin:/usr/sbin:/sbin`)
 * that excludes Homebrew, nvm, fnm, volta, asdf and other tool installers.
 *
 * That minimal PATH propagates from Electron main → the spawned Lilka server →
 * every MCP stdio child (the MCP SDK's `getDefaultEnvironment()` copies
 * `process.env.PATH` into the child). So a user's `node`-based MCP fails with
 * `Executable not found in $PATH: "node"` even though `node` works in their
 * terminal.
 *
 * The fix augments the PATH of the Electron main process before the server is
 * spawned, so the resolved (login-shell) PATH flows down to MCP children.
 */

export interface ResolveDesktopPathOptions {
  /** Current environment. Defaults to the caller-provided value in production. */
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  home?: string;
  /**
   * Login shell to interrogate. Defaults to `env.SHELL`. Injectable for tests.
   */
  shell?: string;
  /**
   * Reads the login-shell PATH. Injectable so tests never spawn a real shell.
   * Returns the raw PATH string, or null when it cannot be determined.
   */
  readShellPath?: (shell: string) => string | null;
}

/**
 * Common locations where `node` (and other CLIs MCP servers rely on) get
 * installed but which a GUI-launched app's PATH usually omits. Version-manager
 * dirs are resolved dynamically where a stable path is not predictable.
 */
function candidateBinDirs(home: string, env: NodeJS.ProcessEnv): string[] {
  const dirs = [
    '/opt/homebrew/bin', // Homebrew on Apple Silicon
    '/opt/homebrew/sbin',
    '/usr/local/bin', // Homebrew on Intel / common manual installs
    '/usr/local/sbin',
    path.join(home, '.local', 'bin'),
    path.join(home, 'bin'),
    path.join(home, '.volta', 'bin'), // Volta
    path.join(home, '.asdf', 'shims'), // asdf
    path.join(home, '.asdf', 'bin'),
    path.join(home, '.deno', 'bin'), // Deno
    path.join(home, '.bun', 'bin'), // Bun
    path.join(home, '.cargo', 'bin'), // Rust-based CLIs
  ];

  // fnm keeps the active Node under a per-shell dir; include its multishells and
  // any explicitly exported dir so `node` resolves under fnm.
  const fnmDir = env.FNM_DIR ? path.join(env.FNM_DIR) : path.join(home, '.fnm');
  dirs.push(path.join(fnmDir, 'current', 'bin'));

  // nvm exports NVM_BIN when a version is active; otherwise fall back to the
  // default alias location if present.
  if (env.NVM_BIN) dirs.push(env.NVM_BIN);
  dirs.push(path.join(home, '.nvm', 'current', 'bin'));

  return dirs;
}

/**
 * Query the user's login shell for its PATH. Uses an interactive login shell so
 * profile files (.zprofile/.zshrc/.bash_profile) that set up version managers
 * are evaluated. Best-effort: returns null on any failure.
 */
function defaultReadShellPath(shell: string): string | null {
  try {
    // `-ilc` = interactive login command. We echo a sentinel so we can extract
    // the PATH cleanly even if the profile prints noise.
    const output = execFileSync(shell, ['-ilc', 'printf "%s" "$PATH"'], {
      encoding: 'utf8',
      timeout: 5_000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const trimmed = output.trim();
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

/**
 * Merge PATH segments, dropping empties and duplicates while preserving order
 * (earlier entries win, matching normal PATH lookup semantics).
 */
function mergePathSegments(segments: string[], delimiter: string): string {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const segment of segments) {
    for (const part of segment.split(delimiter)) {
      const value = part.trim();
      if (!value || seen.has(value)) continue;
      seen.add(value);
      ordered.push(value);
    }
  }
  return ordered.join(delimiter);
}

/**
 * Compute an augmented PATH suitable for spawning the desktop server (and, by
 * inheritance, MCP stdio children) so common toolchains like `node` resolve
 * even when the app was launched from a GUI.
 *
 * On Windows the GUI PATH already matches the user PATH, so this is a no-op that
 * returns the existing PATH unchanged.
 */
export function resolveDesktopEnvPath(options: ResolveDesktopPathOptions = {}): string {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const home = options.home ?? homedir();
  const currentPath = env.PATH ?? env.Path ?? '';

  // Windows does not suffer the GUI-vs-login PATH split; keep it untouched.
  if (platform === 'win32') return currentPath;

  const delimiter = ':';
  const shell = options.shell ?? env.SHELL ?? '';
  const readShellPath = options.readShellPath ?? defaultReadShellPath;

  const segments: string[] = [];
  // 1. Preserve whatever the process already has (never lose existing entries).
  if (currentPath) segments.push(currentPath);
  // 2. Add the login-shell PATH so version managers configured in profiles work.
  if (shell) {
    const shellPath = readShellPath(shell);
    if (shellPath) segments.push(shellPath);
  }
  // 3. Union well-known install dirs as a resilient fallback.
  segments.push(candidateBinDirs(home, env).join(delimiter));

  const merged = mergePathSegments(segments, delimiter);
  return merged.length > 0 ? merged : currentPath;
}
