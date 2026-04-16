import { describe, expect, it } from 'bun:test';
import { GitValidationService } from '@/server/lilka/tools/domain/services/git-validation.service';
import { createPinoLoggerMock } from '../../../../../../../../../utils/logger.mock';

describe('git.util', () => {
  const service = new GitValidationService(createPinoLoggerMock() as any);

  it('validates safe file paths', () => {
    expect(() => service.validateFilePaths(['src/file.ts', 'docs/readme.md'])).not.toThrow();
  });

  it('rejects file paths with special characters', () => {
    expect(() => service.validateFilePaths(['file; rm -rf /'])).toThrow('Invalid file path');
  });

  it('rejects path traversal', () => {
    expect(() => service.validateFilePaths(['../secret'])).toThrow('Path traversal');
  });

  it('sanitizes valid branch names', () => {
    expect(service.sanitizeBranchName('feature/my-branch')).toBe('feature/my-branch');
  });

  it('rejects invalid branch names', () => {
    expect(() => service.sanitizeBranchName('branch; rm -rf')).toThrow('Invalid branch name');
  });

  it('sanitizes commit messages', () => {
    const result = service.sanitizeCommitMessage('Add feature `code`');
    expect(result).toContain('`');
  });

  it('sanitizes remote names', () => {
    expect(service.sanitizeRemoteName('origin')).toBe('origin');
    expect(() => service.sanitizeRemoteName('origin; bad')).toThrow('Invalid remote name');
  });
});
