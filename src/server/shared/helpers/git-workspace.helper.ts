import { execFile } from 'node:child_process';
import { access, readdir, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { HARNESS_DIRECTORY_NAME } from '@/server/shared/schemas/harness-git.schema';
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
const DISCOVERY_CONCURRENCY = 8;
const DISCOVERY_CACHE_TTL_MS = 15_000;

export enum GitWorkspaceKind {
  Unconfigured = 'unconfigured',
  Home = 'home',
  /** Folder project with no Git repository at the root or in direct children. */
  PlainFolder = 'plain_folder',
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

function isGitBinaryMissing(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'ENOENT';
}

function allowMissingGitFallback(): boolean {
  return process.env.LILKA_CLI_ALLOW_ANY_WORKSPACE === 'true';
}

async function hasAncestorGitMarker(startDir: string): Promise<boolean> {
  let current = startDir;
  for (;;) {
    try {
      await access(path.join(current, '.git'));
      return true;
    } catch {
      // Not at this level.
    }
    const parent = path.dirname(current);
    if (parent === current) return false;
    current = parent;
  }
}

// Spawn failures other than a missing Git executable (for example EMFILE) are
// not evidence that a workspace has no repositories. Let callers surface/retry them.
function isGitCommandFailure(error: unknown): boolean {
  return typeof (error as { code?: unknown } | null)?.code === 'number';
}

async function isGitRepository(dirPath: string): Promise<boolean> {
  try {
    await access(path.join(dirPath, '.git'));
  } catch {
    return false;
  }
  try {
    const [{ stdout }, canonicalDir] = await Promise.all([
      execFileAsync('git', ['rev-parse', '--show-toplevel'], { cwd: dirPath, encoding: 'utf8', maxBuffer: 1024 * 1024 }),
      realpath(dirPath),
    ]);
    return (await realpath(stdout.trim())) === canonicalDir;
  } catch (error) {
    if (isGitBinaryMissing(error) && allowMissingGitFallback()) return false;
    if (!isGitCommandFailure(error)) throw error;
    return false;
  }
}

async function runDiscovery(normalizedRoot: string): Promise<string[]> {
  const rootRepository = await isGitRepository(normalizedRoot);
  // An initialized, empty wrapper must not hide the actual child checkouts.
  if (rootRepository && (await hasGitCommit(normalizedRoot))) return [normalizedRoot];

  let entries: import('node:fs').Dirent<string>[];
  try {
    entries = await readdir(normalizedRoot, { withFileTypes: true, encoding: 'utf-8' });
  } catch {
    return [];
  }

  // Composite projects may contain repositories only as direct children.
  // Dirent.isDirectory deliberately excludes symlinks so discovery can never
  // expand the project boundary through a linked folder.
  const candidates = entries
    .filter((entry) => {
      if (!entry.isDirectory() || entry.name === '.git' || GIT_DISCOVERY_PRUNED_DIR_NAMES.has(entry.name)) return false;
      return !entry.name.startsWith('.') || entry.name === HARNESS_DIRECTORY_NAME;
    })
    .map((entry) => path.join(normalizedRoot, entry.name))
    .sort((left, right) => left.localeCompare(right));

  const repos: string[] = [];
  for (let offset = 0; offset < candidates.length && repos.length < MAX_REPOS; offset += DISCOVERY_CONCURRENCY) {
    const batch = candidates.slice(offset, offset + DISCOVERY_CONCURRENCY);
    const matches = await Promise.all(batch.map(async (candidate) => ((await isGitRepository(candidate)) ? candidate : null)));
    for (const repository of matches) {
      if (repository) repos.push(repository);
      if (repos.length === MAX_REPOS) break;
    }
  }
  return repos.length ? repos : rootRepository ? [normalizedRoot] : [];
}

async function hasGitCommit(root: string): Promise<boolean> {
  try {
    await execFileAsync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: root, encoding: 'utf8' });
    return true;
  } catch (error) {
    if (isGitBinaryMissing(error)) return false;
    if (!isGitCommandFailure(error)) throw error;
    return false;
  }
}

export async function discoverGitRepositories(workspaceRoot: string, options?: { fresh?: boolean }): Promise<string[]> {
  const normalizedRoot = await PathHelper.resolveCwd(workspaceRoot);
  const cached = discoveryCache.get(normalizedRoot);
  if (!options?.fresh && cached && cached.expiresAt > Date.now()) return cached.repos;

  const repos = await runDiscovery(normalizedRoot);
  discoveryCache.set(normalizedRoot, { repos, expiresAt: Date.now() + DISCOVERY_CACHE_TTL_MS });
  return repos;
}

function partitionDiscoveredRepositories(root: string, discovered: readonly string[]) {
  const expectedControlRoot = path.join(root, HARNESS_DIRECTORY_NAME);
  const workspaceControlRepository = discovered.find((repository) => repository === expectedControlRoot) ?? null;
  const repositories = discovered.filter((repository) => repository !== workspaceControlRepository);
  return { repositories, workspaceControlRepository };
}

async function inspectEmptyRootRepository(root: string, options?: { fresh?: boolean }): Promise<GitWorkspaceInspection> {
  const discovered = await discoverGitRepositories(root, options);
  const { repositories, workspaceControlRepository } = partitionDiscoveredRepositories(root, discovered);
  const isSingleRoot = repositories.length === 1 && repositories[0] === root;
  return {
    root,
    kind: isSingleRoot ? GitWorkspaceKind.SingleRepository : GitWorkspaceKind.RepositoryContainer,
    repositories,
    workspaceControlRepository,
  };
}

async function inspectNonRepositoryFolder(root: string, options?: { fresh?: boolean }): Promise<GitWorkspaceInspection> {
  const discovered = await discoverGitRepositories(root, options);
  const { repositories, workspaceControlRepository } = partitionDiscoveredRepositories(root, discovered);
  if (repositories.length === 0 && !workspaceControlRepository) {
    return { root, kind: GitWorkspaceKind.PlainFolder, repositories: [] };
  }
  return { root, kind: GitWorkspaceKind.RepositoryContainer, repositories, workspaceControlRepository };
}

async function canFallbackToPlainFolder(root: string, error: unknown): Promise<boolean> {
  if (!isGitBinaryMissing(error)) return false;
  return allowMissingGitFallback() || !(await hasAncestorGitMarker(root));
}

export async function inspectGitWorkspace(workspaceRoot: string, options?: { fresh?: boolean }): Promise<GitWorkspaceInspection> {
  const root = await realpath(workspaceRoot);
  try {
    const { stdout } = await execFileAsync('git', ['rev-parse', '--show-toplevel'], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 1024 * 1024,
    });
    const repositoryRoot = await realpath(stdout.trim());
    if (repositoryRoot !== root || (await hasGitCommit(root))) {
      return { root, kind: GitWorkspaceKind.SingleRepository, repositories: [repositoryRoot] };
    }
    return inspectEmptyRootRepository(root, options);
  } catch (error) {
    if (await canFallbackToPlainFolder(root, error)) {
      return { root, kind: GitWorkspaceKind.PlainFolder, repositories: [] };
    }
    if (!isGitCommandFailure(error)) throw error;
    return inspectNonRepositoryFolder(root, options);
  }
}

/** True when an already-persisted project is the legacy home-backed Default project. */
export function isHomeProjectPath(localFolderPath: string | null | undefined): boolean {
  const trimmed = localFolderPath?.trim();
  if (!trimmed) return false;
  return path.resolve(PathHelper.expandUserHome(trimmed)) === path.resolve(homedir());
}

/** Symlink-aware check for whether a persisted project points at the user's home directory. */
export async function isHomeProjectPathResolved(localFolderPath: string | null | undefined): Promise<boolean> {
  const trimmed = localFolderPath?.trim();
  if (!trimmed) return false;
  if (isHomeProjectPath(trimmed)) return true;
  const [resolvedPath, resolvedHome] = await Promise.all([PathHelper.resolveCwd(trimmed), PathHelper.resolveCwd(homedir())]);
  return resolvedPath === resolvedHome;
}

export async function invalidateGitRepositoryDiscoveryCache(workspaceRoot?: string): Promise<void> {
  if (workspaceRoot === undefined) {
    discoveryCache.clear();
    return;
  }
  const normalizedRoot = await PathHelper.resolveCwd(workspaceRoot);
  discoveryCache.delete(normalizedRoot);
}
