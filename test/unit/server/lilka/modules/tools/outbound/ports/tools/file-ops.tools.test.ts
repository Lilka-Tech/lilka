import { describe, expect, it } from 'bun:test';
import { FileValidationService } from '@/server/lilka/filesystem/domain/services/file-validation.service';
import { FileOpsToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/file-system-tools/file-ops.config';
import { createPinoLoggerMock } from '../../../../../../../../utils/logger.mock';

describe('FileOpsToolsProvider', () => {
  const validator = new FileValidationService(createPinoLoggerMock() as any);
  const tools = new FileOpsToolsProvider(validator).build();

  it('has file_delete, file_move, file_copy, file_rename tools', () => {
    expect(tools.file_delete).toBeDefined();
    expect(tools.file_move).toBeDefined();
    expect(tools.file_copy).toBeDefined();
    expect(tools.file_rename).toBeDefined();
    expect(tools.file_search).toBeDefined();
    expect(tools.file_find).toBeDefined();
  });
});
