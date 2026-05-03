import { describe, expect, it } from 'bun:test';
import { FileValidationService } from '@/server/lilka/filesystem/domain/services/file-validation.service';
import { createPinoLoggerMock } from '../../../../../../../../../utils/logger.mock';

describe('file.util', () => {
  const service = new FileValidationService(createPinoLoggerMock() as any);

  it('validates and resolves allowed paths', () => {
    const result = service.validatePath('./package.json');
    expect(result).toContain('package.json');
  });

  it('throws for paths in denylisted directories', () => {
    expect(() => service.validatePath('~/.ssh/id_rsa')).toThrow('denied');
  });

  it('formats directory entries', () => {
    const entry = service.formatDirEntry({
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
