import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export const DOTAGENTS_SUBDIRECTORIES = ['agents', 'skills', 'hooks', 'lines', 'memories', 'knowledges', 'commands', 'tools', 'triggers'] as const;

export interface TempWorkspaceOptions {
  /** Create `.agents/{agents,skills,hooks,lines,memories,knowledges,commands,tools,triggers}` inside the workspace. */
  dotAgents?: boolean;
  /** Initialize a Git repository with deterministic test author identity and an initial commit. */
  git?: boolean;
}

export interface TempWorkspaceWriteOptions {
  mode?: number;
}

export interface TempWorkspace extends Disposable, AsyncDisposable {
  readonly root: string;
  readonly dotAgentsDir: string;
  path(...parts: string[]): string;
  mkdir(relPath: string): string;
  writeFile(relPath: string, content: string | Uint8Array, options?: TempWorkspaceWriteOptions): string;
  readFile(relPath: string): string;
  exists(relPath: string): boolean;
  cleanup(): void;
}

export interface TempWorkspaceRegistry {
  readonly size: number;
  create(prefix?: string, options?: TempWorkspaceOptions): TempWorkspace;
  track<T extends { cleanup(): void | Promise<void> }>(workspace: T): T;
  cleanupAll(): Promise<void>;
}

/**
 * Applies environment variable overrides and returns an idempotent restore callback.
 * Preserves exact prior state, distinguishing unset (`undefined`) from empty string (`''`).
 */
export function overrideProcessEnv(overrides: Record<string, string | undefined>): () => void {
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(overrides)) {
    previous.set(key, process.env[key]);
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  let restored = false;
  return () => {
    if (restored) return;
    restored = true;
    for (const [key, value] of previous.entries()) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  };
}

function initializeGitRepository(root: string): void {
  const gitEnv = {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
  };
  const runGit = (args: string[]) =>
    execFileSync('git', args, {
      cwd: root,
      env: gitEnv,
      stdio: 'pipe',
    });

  runGit(['init', '--quiet']);
  runGit(['config', 'user.name', 'Lilka Test']);
  runGit(['config', 'user.email', 'test@lilka.invalid']);
  runGit(['config', 'commit.gpgsign', 'false']);
  runGit(['commit', '--allow-empty', '--quiet', '-m', 'chore: initial test commit']);
}

/**
 * Creates an isolated temporary workspace resolved through `realpathSync` so
 * canonical path comparisons (macOS `/var` -> `/private/var`) remain consistent.
 */
export function createTempWorkspace(prefix = 'lilka-test-', options: TempWorkspaceOptions = {}): TempWorkspace {
  const normalizedPrefix = prefix.endsWith('-') ? prefix : `${prefix}-`;
  const rawDir = mkdtempSync(join(tmpdir(), normalizedPrefix));
  const root = realpathSync(rawDir);
  const dotAgentsDir = join(root, '.agents');

  try {
    if (options.dotAgents) {
      mkdirSync(dotAgentsDir, { recursive: true });
      for (const subdir of DOTAGENTS_SUBDIRECTORIES) {
        mkdirSync(join(dotAgentsDir, subdir), { recursive: true });
      }
    }

    if (options.git) {
      initializeGitRepository(root);
    }
  } catch (error) {
    rmSync(root, { recursive: true, force: true });
    throw error;
  }

  let cleaned = false;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    rmSync(root, { recursive: true, force: true });
  };

  const resolvePath = (...parts: string[]) => join(root, ...parts);

  return {
    root,
    dotAgentsDir,
    path: resolvePath,
    mkdir(relPath: string) {
      const target = resolvePath(relPath);
      mkdirSync(target, { recursive: true });
      return target;
    },
    writeFile(relPath: string, content: string | Uint8Array, writeOptions?: TempWorkspaceWriteOptions) {
      const target = resolvePath(relPath);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, content, writeOptions?.mode !== undefined ? { mode: writeOptions.mode } : undefined);
      return target;
    },
    readFile(relPath: string) {
      return readFileSync(resolvePath(relPath), 'utf8');
    },
    exists(relPath: string) {
      return existsSync(resolvePath(relPath));
    },
    cleanup,
    [Symbol.dispose]() {
      cleanup();
    },
    async [Symbol.asyncDispose]() {
      cleanup();
    },
  };
}

/**
 * Tracks temporary workspaces created across test cases and disposes all of them
 * cleanly in `afterEach` / `afterAll`.
 */
export function createTempWorkspaceRegistry(): TempWorkspaceRegistry {
  const tracked: Array<{ cleanup(): void | Promise<void> }> = [];

  return {
    get size() {
      return tracked.length;
    },
    create(prefix?: string, options?: TempWorkspaceOptions) {
      const workspace = createTempWorkspace(prefix, options);
      tracked.push(workspace);
      return workspace;
    },
    track<T extends { cleanup(): void | Promise<void> }>(workspace: T): T {
      tracked.push(workspace);
      return workspace;
    },
    async cleanupAll() {
      const items = tracked.splice(0, tracked.length).reverse();
      const errors: unknown[] = [];
      for (const item of items) {
        try {
          await item.cleanup();
        } catch (error) {
          errors.push(error);
        }
      }
      if (errors.length === 1) throw errors[0];
      if (errors.length > 1) throw new AggregateError(errors, 'Failed to clean up one or more temporary workspaces');
    },
  };
}
