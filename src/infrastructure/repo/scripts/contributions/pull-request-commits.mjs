// Both PR commit-list APIs truncate at 250. The paginated comparison endpoint
// covers the complete immutable base/head range; never trust a partial count.
export async function collectPullRequestCommits(api, repository, pr) {
  const commits = [];
  const seen = new Set();
  for (let page = 1; ; page++) {
    const comparison = await api(`repos/${repository}/compare/${pr.base.sha}...${pr.head.sha}?per_page=100&page=${page}`);
    if (comparison.total_commits !== pr.commits || !Array.isArray(comparison.commits)) throw new Error('PR changed or its complete history is unavailable');
    for (const commit of comparison.commits) {
      if (seen.has(commit.sha)) throw new Error('Duplicate commit in PR pagination');
      seen.add(commit.sha);
      commits.push(commit);
    }
    if (commits.length === pr.commits) return commits;
    if (!comparison.commits.length || commits.length > pr.commits) throw new Error('Incomplete or inconsistent PR commit history');
  }
}
