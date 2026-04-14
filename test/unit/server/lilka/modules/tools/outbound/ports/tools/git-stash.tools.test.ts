import { describe, expect, it } from 'bun:test';
import { GitStashTools } from '@/server/lilka/tools/outbound/registry/tools/git-tools/git-stash.config';

describe('GitStashTools', () => {
  it('has stash tools', () => {
    expect(GitStashTools.git_stash).toBeDefined();
    expect(GitStashTools.git_stash_list).toBeDefined();
    expect(GitStashTools.git_stash_pop).toBeDefined();
    expect(GitStashTools.git_stash_apply).toBeDefined();
    expect(GitStashTools.git_stash_drop).toBeDefined();
  });
});
