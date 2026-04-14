import { describe, expect, it } from 'bun:test';
import { FileValidationService } from '@/server/lilka/filesystem/domain/services/file-validation.service';

describe('file.util', () => {
  it('validates and resolves allowed paths', () => {
    const result = FileValidationService.validatePath('./package.json');
    expect(result).toContain('package.json');
  });

  it('throws for paths outside allowed base', () => {
    expect(() => FileValidationService.validatePath('/etc/passwd')).toThrow('not allowed');
  });

  it('formats directory entries', () => {
    const entry = FileValidationService.formatDirEntry({
      name: 'test.txt',
      isDirectory: false,
      size: 1024,
      mtime: new Date('2024-01-01'),
    });

    expect(entry).toContain('test.txt');
    expect(entry).toContain('1024');
    expect(entry).toContain('-rw-r--r--');
  });
});
