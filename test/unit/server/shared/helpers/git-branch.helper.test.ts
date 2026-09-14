import { describe, expect, it } from 'bun:test';
import {
  isUserFacingGitBranch,
  LILKA_MANAGED_BRANCH_PREFIX,
  parseGitRepositoryBranchListing,
  sanitizeGitBranchName,
  suggestBranchNameFromTitle,
} from '@/server/shared/helpers/git-branch.helper';

describe('git-branch.helper', () => {
  it('uses lilka/ prefix for managed branches', () => {
    expect(LILKA_MANAGED_BRANCH_PREFIX).toBe('lilka/');
  });

  it('filters managed branches from user-facing lists', () => {
    expect(isUserFacingGitBranch('develop')).toBe(true);
    expect(isUserFacingGitBranch('lilka/conversation-deadbeef')).toBe(false);
  });

  it('treats a free-name worktree branch as user-facing (no lilka/ prefix)', () => {
    expect(isUserFacingGitBranch('minha-feature-nova')).toBe(true);
    expect(isUserFacingGitBranch('feature/checkout-fix')).toBe(true);
  });
});

describe('parseGitRepositoryBranchListing', () => {
  it('keeps local branches and adds remote-only refs without duplicating locals', () => {
    expect(
      parseGitRepositoryBranchListing(
        [
          'refs/heads/main',
          'refs/heads/feature/test',
          'refs/remotes/origin/main',
          'refs/remotes/origin/feature/remote-only',
          'refs/remotes/origin/HEAD',
        ].join('\n'),
      ),
    ).toEqual(['feature/test', 'main', 'origin/feature/remote-only']);
  });
});

describe('sanitizeGitBranchName', () => {
  it('keeps a valid name unchanged', () => {
    expect(sanitizeGitBranchName('feature/checkout-fix')).toBe('feature/checkout-fix');
  });

  it('replaces spaces and forbidden characters with hyphens', () => {
    expect(sanitizeGitBranchName('minha branch nova')).toBe('minha-branch-nova');
    expect(sanitizeGitBranchName('fix: bug~with^weird:chars?')).toBe('fix-bug-with-weird-chars');
  });

  it('collapses forbidden sequences and trims edges', () => {
    expect(sanitizeGitBranchName('..lots..of..dots..')).toBe('lots-of-dots');
    expect(sanitizeGitBranchName('/leading/and/trailing/')).toBe('leading/and/trailing');
    expect(sanitizeGitBranchName('a//b')).toBe('a/b');
  });

  it('strips a .lock suffix from each segment', () => {
    expect(sanitizeGitBranchName('feature.lock')).toBe('feature');
    expect(sanitizeGitBranchName('scope/thing.lock')).toBe('scope/thing');
  });

  it('strips repeated .lock suffixes (git rejects any .lock ending)', () => {
    expect(sanitizeGitBranchName('feature.lock.lock')).toBe('feature');
  });

  it('drops a leading dot from each path segment (git rejects segments starting with .)', () => {
    expect(sanitizeGitBranchName('feat/.hidden')).toBe('feat/hidden');
    expect(sanitizeGitBranchName('.leading')).toBe('leading');
  });

  it('rejects reserved names that break git worktree add', () => {
    expect(sanitizeGitBranchName('@')).toBe('');
    expect(sanitizeGitBranchName('HEAD')).toBe('');
  });

  it('strips a leading dash to avoid git option injection', () => {
    expect(sanitizeGitBranchName('-flag')).toBe('flag');
    expect(sanitizeGitBranchName('--force')).toBe('force');
  });

  it('is idempotent', () => {
    for (const input of ['feat/.hidden', 'feature.lock.lock', 'fix: bug~x', '-flag', '..dots..', 'a//b', 'Minha Branch']) {
      const once = sanitizeGitBranchName(input);
      expect(sanitizeGitBranchName(once)).toBe(once);
    }
  });

  it('returns empty for unusable input', () => {
    expect(sanitizeGitBranchName('')).toBe('');
    expect(sanitizeGitBranchName('   ')).toBe('');
    expect(sanitizeGitBranchName('@')).toBe('');
    expect(sanitizeGitBranchName('...')).toBe('');
  });
});

describe('suggestBranchNameFromTitle', () => {
  it('slugifies a title into a hyphenated ascii name', () => {
    expect(suggestBranchNameFromTitle('Corrigir bug no checkout')).toBe('corrigir-bug-no-checkout');
  });

  it('drops accents and punctuation', () => {
    expect(suggestBranchNameFromTitle('Ação: refatorar módulo!')).toBe('acao-refatorar-modulo');
  });

  it('clamps to the max length without trailing hyphen', () => {
    const long = 'palavra '.repeat(20);
    const suggestion = suggestBranchNameFromTitle(long, 20);
    expect(suggestion.length).toBeLessThanOrEqual(20);
    expect(suggestion.endsWith('-')).toBe(false);
  });

  it('returns empty when nothing usable remains', () => {
    expect(suggestBranchNameFromTitle('')).toBe('');
    expect(suggestBranchNameFromTitle('   !!!  ')).toBe('');
  });
});
