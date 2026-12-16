import { describe, expect, it } from 'bun:test';
import {
  isUserFacingGitBranch,
  LILKA_MANAGED_BRANCH_PREFIX,
  parseGitRepositoryBranchListing,
  sanitizeGitBranchName,
  suggestBranchNameFromTitle,
} from '@/server/shared/helpers/git-branch.helper';
import {
  buildStableGitOriginRef,
  isValidGitRemoteUrl,
  normalizeGitRemoteUrlForComparison,
  sanitizeGitRemoteUrl,
} from '@/server/shared/helpers/git-origin-url.helper';

describe('git-branch.helper', () => {
  it('uses lilka/ prefix for managed branches and filters them from user-facing lists', () => {
    expect(LILKA_MANAGED_BRANCH_PREFIX).toBe('lilka/');
    expect(isUserFacingGitBranch('develop')).toBe(true);
    expect(isUserFacingGitBranch('lilka/conversation-deadbeef')).toBe(false);
    expect(isUserFacingGitBranch('minha-feature-nova')).toBe(true);
    expect(isUserFacingGitBranch('feature/checkout-fix')).toBe(true);
  });

  it('keeps local branches and adds remote-only refs without duplicating locals', () => {
    expect(
      parseGitRepositoryBranchListing(
        ['refs/heads/main', 'refs/heads/feature/test', 'refs/remotes/origin/main', 'refs/remotes/origin/feature/remote-only', 'refs/remotes/origin/HEAD'].join(
          '\n',
        ),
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

  it('strips .lock suffixes, leading dots, reserved names, and leading dashes', () => {
    expect(sanitizeGitBranchName('feature.lock')).toBe('feature');
    expect(sanitizeGitBranchName('scope/thing.lock')).toBe('scope/thing');
    expect(sanitizeGitBranchName('feature.lock.lock')).toBe('feature');
    expect(sanitizeGitBranchName('feat/.hidden')).toBe('feat/hidden');
    expect(sanitizeGitBranchName('.leading')).toBe('leading');
    expect(sanitizeGitBranchName('@')).toBe('');
    expect(sanitizeGitBranchName('HEAD')).toBe('');
    expect(sanitizeGitBranchName('-flag')).toBe('flag');
    expect(sanitizeGitBranchName('--force')).toBe('force');
  });

  it('is idempotent and returns empty for unusable input', () => {
    for (const input of ['feat/.hidden', 'feature.lock.lock', 'fix: bug~x', '-flag', '..dots..', 'a//b', 'Minha Branch']) {
      const once = sanitizeGitBranchName(input);
      expect(sanitizeGitBranchName(once)).toBe(once);
    }
    expect(sanitizeGitBranchName('')).toBe('');
    expect(sanitizeGitBranchName('   ')).toBe('');
    expect(sanitizeGitBranchName('...')).toBe('');
  });
});

describe('suggestBranchNameFromTitle', () => {
  it('slugifies titles, drops accents, clamps length, and returns empty for unusable input', () => {
    expect(suggestBranchNameFromTitle('Corrigir bug no checkout')).toBe('corrigir-bug-no-checkout');
    expect(suggestBranchNameFromTitle('Ação: refatorar módulo!')).toBe('acao-refatorar-modulo');

    const suggestion = suggestBranchNameFromTitle('palavra '.repeat(20), 20);
    expect(suggestion.length).toBeLessThanOrEqual(20);
    expect(suggestion.endsWith('-')).toBe(false);

    expect(suggestBranchNameFromTitle('')).toBe('');
    expect(suggestBranchNameFromTitle('   !!!  ')).toBe('');
  });
});

describe('git-origin-url.helper', () => {
  it('sanitizes embedded credentials from https URLs', () => {
    expect(sanitizeGitRemoteUrl('https://user:token@github.com/org/repo.git')).toBe('https://github.com/org/repo.git');
  });

  it('accepts https and git@ URLs', () => {
    expect(isValidGitRemoteUrl('https://github.com/org/repo.git')).toBe(true);
    expect(isValidGitRemoteUrl('git@github.com:org/repo.git')).toBe(true);
    expect(isValidGitRemoteUrl('ftp://example.com/repo.git')).toBe(false);
  });

  it('normalizes URLs for comparison and builds stable refs', () => {
    expect(normalizeGitRemoteUrlForComparison('https://GitHub.com/org/repo.git')).toBe('https://github.com/org/repo');
    expect(normalizeGitRemoteUrlForComparison('git@github.com:org/repo.git')).toBe('git@github.com/org/repo');
    expect(buildStableGitOriginRef('project-1', 'backend')).toBe(buildStableGitOriginRef('project-1', 'backend'));
    expect(buildStableGitOriginRef('project-1', 'backend')).not.toBe(buildStableGitOriginRef('project-1', 'frontend'));
  });
});
