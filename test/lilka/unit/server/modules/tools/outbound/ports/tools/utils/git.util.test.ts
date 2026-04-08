import { describe, expect, it } from 'bun:test';
import {
  sanitizeBranchName,
  sanitizeCommitMessage,
  sanitizeRemoteName,
  validateFilePaths,
} from '@/server/modules/lilka/tools/outbound/ports/tools/utils/git.util';

describe('git.util', () => {
  it('validates safe file paths', () => {
    expect(() => validateFilePaths(['src/file.ts', 'docs/readme.md'])).not.toThrow();
  });

  it('rejects file paths with special characters', () => {
    expect(() => validateFilePaths(['file; rm -rf /'])).toThrow('Invalid file path');
  });

  it('rejects path traversal', () => {
    expect(() => validateFilePaths(['../secret'])).toThrow('Path traversal');
  });

  it('sanitizes valid branch names', () => {
    expect(sanitizeBranchName('feature/my-branch')).toBe('feature/my-branch');
  });

  it('rejects invalid branch names', () => {
    expect(() => sanitizeBranchName('branch; rm -rf')).toThrow('Invalid branch name');
  });

  it('sanitizes commit messages', () => {
    const result = sanitizeCommitMessage('Add feature `code`');
    expect(result).toContain('`');
  });

  it('sanitizes remote names', () => {
    expect(sanitizeRemoteName('origin')).toBe('origin');
    expect(() => sanitizeRemoteName('origin; bad')).toThrow('Invalid remote name');
  });
});
