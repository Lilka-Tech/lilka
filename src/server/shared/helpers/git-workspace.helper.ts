import { execFile } from 'node:child_process';
import { access, readdir, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { PathHelper } from './path.helper';

const execFileAsync = promisify(execFile);
// Repository discovery is intentionally shallower than the file explorer.
// These directories remain visible and expandable in Code/Files; they are
// pruned only from the automatic search for independent Git repository roots.
export const GIT_DISCOVERY_PRUNED_DIR_NAMES = new Set([
  'node_modules',
  'dist',
  'build',
  'coverage',
  '.next',
  '.nuxt',
  'vendor',
  '.turbo',
  '.cache',
  '.worktrees',
  '.codex-tmp',
]);
const MAX_REPOS = 65;
const MAX_DEPTH = 6;
const DISCOVERY_CACHE_TTL_MS = 15_000;

export enum GitWorkspaceKind {
  Unconfigured = 'unconfigured',
  Home = 'home',
  SingleRepository = 'single_repository',
  RepositoryContainer = 'repository_container',
}

export interface GitWorkspaceInspection {
  root: string;
  kind: GitWorkspaceKind;
  repositories: string[];
  /** Dedicated Git repository containing the shared harness in a composite workspace. */
  workspaceControlRepository?: string | null;
}

interface DiscoveryCacheEntry {
  repos: string[];
  expiresAt: number;
}

const discoveryCache = new Map<string, DiscoveryCacheEntry>();

async function isGitRepository(dirPath: string): Promise<boolean> {
  try {
    await access(path.join(dirPath, '.git'));
    const [{ stdout }, canonicalDir] = await Promise.all([
      execFileAsync('git', ['rev-parse', '--show-toplevel'], { cwd: dirPath, encoding: 'utf8', maxBuffer: 1024 * 1024 }),
      realpath(dirPath),
    ]);
    return (await realpath(stdout.trim())) === canonicalDir;
  } catch {
    return false;
  }
}

async function runDiscovery(normalizedRoot: string): Promise<string[]> {
  const repos: string[] = [];
  const seen = new Set<string>();
  const queue: Array<{ dir: string; depth: number }> = [{ dir: normalizedRoot, depth: 0 }];

  while (queue.length > 0 && repos.length < MAX_REPOS) {
    const current = queue.shift();
    if (!current) break;
    const { dir, depth } = current;
    if (seen.has(dir)) continue;
    seen.add(dir);

    if (await isGitRepository(dir)) {
      repos.push(dir);
      // A repository owns everything below its root, including submodules and
      // nested Git metadata. Composite workspaces only contain independent,
      // top-level repositories.
      continue;
    }
    if (depth >= MAX_DEPTH) continue;

    let entries: import('node:fs').Dirent<string>[];
    try {
      entries = await readdir(dir, { withFileTypes: true, encoding: 'utf-8' });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name === '.git' || GIT_DISCOVERY_PRUNED_DIR_NAMES.has(entry.name)) continue;
      if (entry.name.startsWith('.') && entry.name !== '.lilka') continue;
      queue.push({ dir: path.join(dir, entry.name), depth: depth + 1 });
    }
  }

  return repos;
}

export async function discoverGitRepositories(workspaceRoot: string, options?: { fresh?: boolean }): Promise<string[]> {
  const normalizedRoot = await PathHelper.resolveCwd(workspaceRoot);
  const cached = discoveryCache.get(normalizedRoot);
  if (!options?.fresh && cached && cached.expiresAt > Date.now()) return cached.repos;

  const repos = await runDiscovery(normalizedRoot);
  discoveryCache.set(normalizedRoot, { repos, expiresAt: Date.now() + DISCOVERY_CACHE_TTL_MS });
  return repos;
}

export async function inspectGitWorkspace(workspaceRoot: string, options?: { fresh?: boolean }): Promise<GitWorkspaceInspection> {
  const root = await realpath(workspaceRoot);
  const canonicalHome = await realpath(homedir());
  if (root === canonicalHome) return { root, kind: GitWorkspaceKind.Home, repositories: [] };

  try {
    const { stdout } = await execFileAsync('git', ['rev-parse', '--show-toplevel'], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 1024 * 1024,
    });
    const repositoryRoot = await realpath(stdout.trim());
    return { root, kind: GitWorkspaceKind.SingleRepository, repositories: [repositoryRoot] };
  } catch {
    const discovered = await discoverGitRepositories(root, options);
    const expectedControlRoot = path.join(root, '.lilka');
    const workspaceControlRepository = discovered.find((repository) => repository === expectedControlRoot) ?? null;
    const repositories = discovered.filter((repository) => repository !== workspaceControlRepository);
    return { root, kind: GitWorkspaceKind.RepositoryContainer, repositories, workspaceControlRepository };
  }
}

/** True when a project's configured folder is the user's home directory (the default Lilka project). */
export function isHomeProjectPath(localFolderPath: string | null | undefined): boolean {
  return Boolean(localFolderPath?.trim() && localFolderPath === homedir());
}

export async function invalidateGitRepositoryDiscoveryCache(workspaceRoot?: string): Promise<void> {
  if (workspaceRoot === undefined) {
    discoveryCache.clear();
    return;
  }
  const normalizedRoot = await PathHelper.resolveCwd(workspaceRoot);
  discoveryCache.delete(normalizedRoot);
}
