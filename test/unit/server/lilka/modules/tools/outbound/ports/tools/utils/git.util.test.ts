import { describe, expect, it } from 'bun:test';
import { GitValidationService } from '@/server/lilka/tools/domain/services/git-validation.service';

describe('git.util', () => {
  it('validates safe file paths', () => {
    expect(() =>
      GitValidationService.validateFilePaths(['src/file.ts', 'docs/readme.md']),
    ).not.toThrow();
  });

  it('rejects file paths with special characters', () => {
    expect(() => GitValidationService.validateFilePaths(['file; rm -rf /'])).toThrow(
      'Invalid file path',
    );
  });

  it('rejects path traversal', () => {
    expect(() => GitValidationService.validateFilePaths(['../secret'])).toThrow('Path traversal');
  });

  it('sanitizes valid branch names', () => {
    expect(GitValidationService.sanitizeBranchName('feature/my-branch')).toBe('feature/my-branch');
  });

  it('rejects invalid branch names', () => {
    expect(() => GitValidationService.sanitizeBranchName('branch; rm -rf')).toThrow(
      'Invalid branch name',
    );
  });

  it('sanitizes commit messages', () => {
    const result = GitValidationService.sanitizeCommitMessage('Add feature `code`');
    expect(result).toContain('`');
  });

  it('sanitizes remote names', () => {
    expect(GitValidationService.sanitizeRemoteName('origin')).toBe('origin');
    expect(() => GitValidationService.sanitizeRemoteName('origin; bad')).toThrow(
      'Invalid remote name',
    );
  });
});
