import { describe, expect, it } from 'bun:test';
import { FileValidationService } from '@/server/lilka/filesystem/domain/services/file-validation.service';
import { DirToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/file-system-tools/dir.config';
import { createPinoLoggerMock } from '../../../../../../../../utils/logger.mock';

describe('DirToolsProvider', () => {
  const validator = new FileValidationService(createPinoLoggerMock() as any);
  const provider = new DirToolsProvider(validator);
  const tools = provider.build();

  it('has dir_create tool', () => {
    expect(tools.dir_create).toBeDefined();
    expect(tools.dir_create.name).toBe('dir_create');
  });

  it('has correct parameter schema for dir_create', () => {
    const schema = tools.dir_create.parametersSchema;
    expect(schema.required).toContain('path');
  });
});
