import { existsSync } from 'node:fs';

/**
 * Resolves the interactive shell that terminals (used by users, agents and, by
 * environment inheritance, MCP servers) should launch, so it matches the
 * operating system the desktop app runs on and loads the user's own profile
 * (`.zshrc`/`.zprofile`, `.bashrc`/`.bash_profile`, PowerShell `$PROFILE`, ...).
 *
 * Before this helper the terminal hardcoded `/bin/zsh`, which broke on Linux
 * (bash) and Windows (PowerShell/cmd) and started shells without loading the
 * user's profile, so their aliases, functions and PATH tweaks were missing.
 */

export interface ResolveUserShellOptions {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  /** Existence check for candidate shell binaries. Injectable for tests. */
  exists?: (path: string) => boolean;
}

export interface ResolvedUserShell {
  /** Absolute path or command name of the shell to spawn. */
  shell: string;
  /**
   * Args that start an interactive session which loads the user's profile.
   * For a PTY (long-lived interactive terminal) these produce a login +
   * interactive shell on unix; on Windows PowerShell they enable the profile.
   */
  interactiveArgs: string[];
  /**
   * Build the args to run a single command through the resolved shell while
   * still loading the user's profile (so aliases/PATH from the profile apply).
   */
  commandArgs: (command: string) => string[];
  /** True when the resolved shell is a POSIX shell (zsh/bash/sh/fish). */
  isPosix: boolean;
}

const POWERSHELL_CANDIDATES = [
  // Prefer cross-platform PowerShell 7+, then Windows PowerShell.
  'pwsh.exe',
  'pwsh',
  'powershell.exe',
];

const WINDOWS_POWERSHELL_PATHS = ['C:\\Program Files\\PowerShell\\7\\pwsh.exe', 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'];

function isPowerShell(shell: string): boolean {
  const normalized = shell.toLowerCase();
  return normalized.includes('pwsh') || normalized.includes('powershell');
}

function isCmd(shell: string): boolean {
  return shell.toLowerCase().includes('cmd');
}

/**
 * Windows: prefer the user's configured shell, then PowerShell 7, then Windows
 * PowerShell, and finally `%ComSpec%`/cmd.exe. PowerShell loads `$PROFILE`
 * automatically (we deliberately do NOT pass `-NoProfile`); cmd has no profile.
 */
function resolveWindowsShell(env: NodeJS.ProcessEnv, exists: (path: string) => boolean): ResolvedUserShell {
  const configured = env.LILKA_TERMINAL_SHELL?.trim() || env.SHELL?.trim();
  const explicit = configured && (isPowerShell(configured) || isCmd(configured) || exists(configured)) ? configured : null;

  const shell =
    explicit ??
    POWERSHELL_CANDIDATES.find((candidate) => exists(candidate)) ??
    WINDOWS_POWERSHELL_PATHS.find((candidate) => exists(candidate)) ??
    env.ComSpec?.trim() ??
    'powershell.exe';

  if (isCmd(shell)) {
    return {
      shell,
      interactiveArgs: [],
      // cmd has no user profile; /d skips AutoRun, /c runs the command.
      commandArgs: (command) => ['/d', '/c', command],
      isPosix: false,
    };
  }

  // PowerShell: an interactive session loads $PROFILE by default. For one-shot
  // commands we still load the profile so the environment matches the terminal.
  return {
    shell,
    interactiveArgs: ['-NoLogo'],
    commandArgs: (command) => ['-NoLogo', '-Command', command],
    isPosix: false,
  };
}

/**
 * Unix (macOS/Linux): use the user's login shell from `$SHELL`, falling back to
 * a sane per-platform default. Interactive PTYs use `-l -i` so profile files are
 * evaluated; one-shot commands use `-l -c` so the profile still applies.
 */
function resolveUnixShell(platform: NodeJS.Platform, env: NodeJS.ProcessEnv): ResolvedUserShell {
  const configured = env.LILKA_TERMINAL_SHELL?.trim() || env.SHELL?.trim();
  const fallback = platform === 'darwin' ? '/bin/zsh' : '/bin/bash';
  // $SHELL (or the explicit override) is authoritative on unix; only fall back
  // to a per-platform default when nothing is configured.
  const shell = configured || fallback;

  const isFish = shell.toLowerCase().includes('fish');

  // fish does not accept `-l -i` the same way; keep it simple and rely on fish
  // sourcing config.fish for login/interactive shells.
  const interactiveArgs = isFish ? ['--login', '--interactive'] : ['-l', '-i'];
  const commandArgs = (command: string): string[] => (isFish ? ['--login', '-c', command] : ['-l', '-c', command]);

  return { shell, interactiveArgs, commandArgs, isPosix: true };
}

/**
 * Resolve the OS-appropriate interactive shell and the args needed to load the
 * user's profile, for both long-lived PTYs and one-shot command execution.
 */
export function resolveUserShell(options: ResolveUserShellOptions = {}): ResolvedUserShell {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const exists = options.exists ?? existsSync;

  return platform === 'win32' ? resolveWindowsShell(env, exists) : resolveUnixShell(platform, env);
}
