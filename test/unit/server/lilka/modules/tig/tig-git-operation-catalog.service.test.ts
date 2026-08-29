import { describe, expect, it } from 'bun:test';
import { TigGitOperationCatalogService } from '@/server/lilka/tig/domain/services/tig-git-operation-catalog.service';

describe('TigGitOperationCatalogService', () => {
  const catalog = new TigGitOperationCatalogService();

  it('maps every mutable Git tool to the real mutation and argv', () => {
    const expected = {
      git_add: 'stage', git_commit: 'commit', git_reset: 'reset', git_reset_hard: 'reset',
      git_branch_create: 'branch', git_branch_checkout: 'checkout', git_branch_delete: 'branch', git_branch_merge: 'merge',
      git_push: 'push', git_pull: 'pull', git_fetch: 'fetch', git_clone: 'clone', git_stash: 'stash',
      git_stash_pop: 'stash', git_stash_apply: 'stash', git_stash_drop: 'stash', git_tag_create: 'tag', git_tag_delete: 'tag',
    } as const;
    for (const [tool, operation] of Object.entries(expected)) expect(catalog.resolve(tool, {} as never)?.operation).toBe(operation);
    expect(catalog.resolve('git_push', { remote: 'origin', branch: 'HEAD:feature/tig' })?.argv).toEqual(['push', 'origin', 'HEAD:feature/tig']);
    expect(catalog.resolve('git_status', {})).toBeNull();
  });

  it('extracts every Git mutation from run_shell, including absolute binaries', () => {
    const resolved = catalog.resolve('run_shell', { command: '/usr/bin/git add file && git commit -m ok; git push origin HEAD:feature/tig' });
    expect(resolved?.operations?.map((item) => item.operation)).toEqual(['stage', 'commit', 'push']);
    expect(resolved?.shellCommand).toContain('/usr/bin/git add');
  });
});
