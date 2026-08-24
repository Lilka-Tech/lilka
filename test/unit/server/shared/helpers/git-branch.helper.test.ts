import { describe, expect, it } from 'bun:test';
import { isUserFacingGitBranch, LILKA_MANAGED_BRANCH_PREFIX } from '@/server/shared/helpers/git-branch.helper';

describe('git-branch.helper', () => {
  it('uses lilka/ prefix for managed branches', () => {
    expect(LILKA_MANAGED_BRANCH_PREFIX).toBe('lilka/');
  });

  it('filters managed branches from user-facing lists', () => {
    expect(isUserFacingGitBranch('develop')).toBe(true);
    expect(isUserFacingGitBranch('lilka/conversation-deadbeef')).toBe(false);
  });
});
