import { describe, expect, it } from 'bun:test';
import { resolveActiveGitRepository } from '@/client/lilka/features/projects/components/GitBranchBar/resolveActiveGitRepository';

describe('resolveActiveGitRepository', () => {
  const overview = [
    { path: '/private/var/folders/repo-a', name: 'repo-a' },
    { path: '/private/var/folders/repo-b', name: 'repo-b' },
  ];

  it('matches stored project path to canonical overview path', () => {
    const result = resolveActiveGitRepository('/Users/dev/workspace/repo-a', ['/Users/dev/workspace/repo-a', '/Users/dev/workspace/repo-b'], overview);
    expect(result.path).toBe('/private/var/folders/repo-a');
    expect(result.overview?.name).toBe('repo-a');
  });

  it('falls back to the first overview repository', () => {
    const result = resolveActiveGitRepository(null, ['/Users/dev/workspace/repo-a'], overview);
    expect(result.path).toBe('/private/var/folders/repo-a');
    expect(result.overview?.name).toBe('repo-a');
  });

  it('matches by repository basename when full paths differ', () => {
    const result = resolveActiveGitRepository('/tmp/other/repo-b', ['/tmp/other/repo-b'], overview);
    expect(result.path).toBe('/private/var/folders/repo-b');
    expect(result.overview?.name).toBe('repo-b');
  });
});
