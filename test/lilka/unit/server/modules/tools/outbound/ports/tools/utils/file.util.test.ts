import { describe, expect, it } from 'bun:test';
import {
  formatDirEntry,
  validatePath,
} from '@/server/modules/lilka/tools/outbound/ports/tools/utils/file.util';

describe('file.util', () => {
  it('validates and resolves allowed paths', () => {
    const result = validatePath('./package.json');
    expect(result).toContain('package.json');
  });

  it('throws for paths outside allowed base', () => {
    expect(() => validatePath('/etc/passwd')).toThrow('not allowed');
  });

  it('formats directory entries', () => {
    const entry = formatDirEntry({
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
