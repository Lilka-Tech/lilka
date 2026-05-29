import { describe, expect, it } from 'bun:test';
import { FileValidationService } from '@/server/lilka/filesystem/domain/services/file-validation.service';
import { createPinoLoggerMock } from '../../../../../../../../../utils/logger.mock';

describe('file.util', () => {
  const service = new FileValidationService(createPinoLoggerMock() as any);

  it('validates and resolves allowed paths', async () => {
    const result = await service.validatePath('./package.json');
    expect(result).toContain('package.json');
  });

  it('throws for invalid paths', async () => {
    await expect(service.validatePath('./nonexistent_path_xyz_123')).rejects.toThrow();
  });

  it('formats directory entries', () => {
    const entry = service.formatDirEntry({
      name: 'test.txt',
      isDirectory: false,
      size: 1024,
      updatedAt: new Date('2024-01-01'),
      createdAt: new Date('2024-01-01'),
      mode: 0o100644,
    });

    expect(entry.name).toBe('test.txt');
    expect(entry.type).toBe('file');
    expect(entry.sizeBytes).toBe(1024);
  });
});
