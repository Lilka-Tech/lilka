import { describe, expect, it } from 'bun:test';
import { GitTools } from '@/server/modules/lilka/tools/outbound/seed/tools/git-tools/git.tool';

describe('GitTools', () => {
  it('combines all git sub-tools', () => {
    expect(GitTools.git_status).toBeDefined();
    expect(GitTools.git_branch_list).toBeDefined();
    expect(GitTools.git_push).toBeDefined();
    expect(GitTools.git_stash).toBeDefined();
    expect(GitTools.git_tag_list).toBeDefined();
  });
});
