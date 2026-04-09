import { describe, expect, it } from 'bun:test';
import { GitBranchTools } from '@/server/modules/lilka/tools/outbound/seed/tools/git-tools/git-branch.tools';

describe('GitBranchTools', () => {
  it('has branch tools', () => {
    expect(GitBranchTools.git_branch_list).toBeDefined();
    expect(GitBranchTools.git_branch_create).toBeDefined();
    expect(GitBranchTools.git_branch_checkout).toBeDefined();
    expect(GitBranchTools.git_branch_delete).toBeDefined();
    expect(GitBranchTools.git_branch_merge).toBeDefined();
  });
});
