import { access, readdir } from 'node:fs/promises';
import path from 'node:path';
import { PathHelper } from '@server/shared/helpers/path.helper';

const SKIP_DIR_NAMES = new Set(['node_modules', 'dist', 'build', 'coverage', '.next', '.nuxt', 'vendor', '.turbo', '.cache']);
const MAX_REPOS = 24;
const MAX_DEPTH = 6;

async function isGitRepository(dirPath: string): Promise<boolean> {
  try {
    await access(path.join(dirPath, '.git'));
    return true;
  } catch {
    return false;
  }
}

export async function discoverGitRepositories(workspaceRoot: string): Promise<string[]> {
  const normalizedRoot = await PathHelper.resolveCwd(workspaceRoot);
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
    }

    if (depth >= MAX_DEPTH) continue;

    let entries: import('node:fs').Dirent<string>[];
    try {
      entries = await readdir(dir, { withFileTypes: true, encoding: 'utf-8' });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name === '.git') continue;
      if (SKIP_DIR_NAMES.has(entry.name)) continue;
      queue.push({ dir: path.join(dir, entry.name), depth: depth + 1 });
    }
  }

  return repos;
}
