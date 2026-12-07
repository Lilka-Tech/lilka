import { describe, expect, it } from 'bun:test';
import { collectPullRequestCommits } from '../../../src/infrastructure/repo/scripts/contributions/pull-request-commits.mjs';

const pr = { base: { sha: 'base-sha' }, head: { sha: 'head-sha' }, commits: 351 };
describe('complete PR contributor history', () => {
  it('includes the author after the 250-commit API boundary', async () => {
    const paths: string[] = [];
    const commits = await collectPullRequestCommits(
      async (path: string) => {
        paths.push(path);
        const page = Number(new URL(`https://api.github.com/${path}`).searchParams.get('page'));
        return {
          total_commits: 351,
          commits: Array.from({ length: Math.min(100, 351 - (page - 1) * 100) }, (_, i) => ({
            sha: String((page - 1) * 100 + i),
            author: { login: page === 4 ? 'late-contributor' : 'alice' },
          })),
        };
      },
      'owner/repo',
      pr,
    );
    expect(commits).toHaveLength(351);
    expect(commits[350].author.login).toBe('late-contributor');
    expect(paths).toHaveLength(4);
    expect(paths.every((path) => path.includes('/compare/base-sha...head-sha?'))).toBe(true);
  });
  it('rejects missing pages, changed counts and duplicate commits', async () => {
    await expect(collectPullRequestCommits(async () => ({ total_commits: 351, commits: [] }), 'owner/repo', pr)).rejects.toThrow('Incomplete');
    await expect(collectPullRequestCommits(async () => ({ total_commits: 350, commits: [] }), 'owner/repo', pr)).rejects.toThrow('PR changed');
    await expect(collectPullRequestCommits(async () => ({ total_commits: 351, commits: [{ sha: 'repeated' }] }), 'owner/repo', pr)).rejects.toThrow(
      'Duplicate',
    );
  });
});
