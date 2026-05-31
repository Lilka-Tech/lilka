import { describe, expect, it } from 'bun:test';
import { FileWriteToolsProvider } from '@/server/lilka/tools/outbound/tools/system/filesystem/file-write.tools';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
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
