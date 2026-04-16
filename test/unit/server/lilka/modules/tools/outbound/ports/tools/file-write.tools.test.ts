import { describe, expect, it } from 'bun:test';
import { FileValidationService } from '@/server/lilka/filesystem/domain/services/file-validation.service';
import { FileWriteToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/file-system-tools/file-write.config';
import { createPinoLoggerMock } from '../../../../../../../../utils/logger.mock';

describe('FileWriteToolsProvider', () => {
  const validator = new FileValidationService(createPinoLoggerMock() as any);
  const tools = new FileWriteToolsProvider(validator).build();

  it('has file_write, file_create, file_append, file_replace_text tools', () => {
    expect(tools.file_write).toBeDefined();
    expect(tools.file_create).toBeDefined();
    expect(tools.file_append).toBeDefined();
    expect(tools.file_replace_text).toBeDefined();
  });
});
