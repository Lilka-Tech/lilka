import { describe, expect, it } from 'bun:test';
import {
  buildStableGitOriginRef,
  isValidGitRemoteUrl,
  normalizeGitRemoteUrlForComparison,
  sanitizeGitRemoteUrl,
} from '@/server/shared/helpers/git-origin-url.helper';

describe('git-origin-url.helper', () => {
  it('sanitizes embedded credentials from https URLs', () => {
    expect(sanitizeGitRemoteUrl('https://user:token@github.com/org/repo.git')).toBe('https://github.com/org/repo.git');
  });

  it('accepts https and git@ URLs', () => {
    expect(isValidGitRemoteUrl('https://github.com/org/repo.git')).toBe(true);
    expect(isValidGitRemoteUrl('git@github.com:org/repo.git')).toBe(true);
    expect(isValidGitRemoteUrl('ftp://example.com/repo.git')).toBe(false);
  });

  it('normalizes URLs for comparison', () => {
    expect(normalizeGitRemoteUrlForComparison('https://GitHub.com/org/repo.git')).toBe('https://github.com/org/repo');
    expect(normalizeGitRemoteUrlForComparison('git@github.com:org/repo.git')).toBe('git@github.com/org/repo');
  });

  it('builds stable refs for the same project key', () => {
    expect(buildStableGitOriginRef('project-1', 'backend')).toBe(buildStableGitOriginRef('project-1', 'backend'));
    expect(buildStableGitOriginRef('project-1', 'backend')).not.toBe(buildStableGitOriginRef('project-1', 'frontend'));
  });
});
