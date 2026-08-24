export interface GitRepositoryOverviewLike {
  path: string;
  name: string;
}

function normalizeRepoPath(value: string): string {
  return value.replace(/\\/g, '/').replace(/\/+$/, '');
}

function pathsMatch(a: string, b: string): boolean {
  const left = normalizeRepoPath(a);
  const right = normalizeRepoPath(b);
  if (left === right) return true;
  if (left.endsWith(`/${right}`) || right.endsWith(`/${left}`)) return true;
  const leftBase = left.split('/').pop();
  const rightBase = right.split('/').pop();
  return Boolean(leftBase && rightBase && leftBase === rightBase);
}

export function resolveActiveGitRepository(
  storedPath: string | null,
  projectRepositories: string[],
  overviewRepositories: GitRepositoryOverviewLike[],
): { path: string; overview: GitRepositoryOverviewLike | null } {
  if (overviewRepositories.length === 0) {
    return { path: storedPath ?? projectRepositories[0] ?? '', overview: null };
  }

  if (storedPath) {
    const overviewMatch = overviewRepositories.find((repo) => pathsMatch(repo.path, storedPath));
    if (overviewMatch) return { path: overviewMatch.path, overview: overviewMatch };

    const projectMatch = projectRepositories.find((repo) => pathsMatch(repo, storedPath));
    if (projectMatch) {
      const matchedOverview = overviewRepositories.find((repo) => pathsMatch(repo.path, projectMatch));
      if (matchedOverview) return { path: matchedOverview.path, overview: matchedOverview };
    }
  }

  const first = overviewRepositories[0];
  return { path: first.path, overview: first };
}
