import { describe, expect, it } from 'bun:test';
import { GitStashTools } from '@/server/modules/lilka/tools/outbound/seed/tools/git-tools/git-stash.tools';

describe('GitStashTools', () => {
  it('has stash tools', () => {
    expect(GitStashTools.git_stash).toBeDefined();
    expect(GitStashTools.git_stash_list).toBeDefined();
    expect(GitStashTools.git_stash_pop).toBeDefined();
    expect(GitStashTools.git_stash_apply).toBeDefined();
    expect(GitStashTools.git_stash_drop).toBeDefined();
  });
});
