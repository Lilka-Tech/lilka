import { describe, expect, it } from 'bun:test';
import { FileValidationService } from '@/server/lilka/filesystem/domain/services/file-validation.service';
import { FileReadToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/file-system-tools/file-read.config';
import { createPinoLoggerMock } from '../../../../../../../../utils/logger.mock';

describe('FileReadToolsProvider', () => {
  const validator = new FileValidationService(createPinoLoggerMock() as any);
  const tools = new FileReadToolsProvider(validator).build();

  it('has file_read, file_line_count, file_stat, file_read_range, file_diff, file_list, dir_list tools', () => {
    expect(tools.file_read).toBeDefined();
    expect(tools.file_line_count).toBeDefined();
    expect(tools.file_stat).toBeDefined();
    expect(tools.file_read_range).toBeDefined();
    expect(tools.file_diff).toBeDefined();
    expect(tools.file_list).toBeDefined();
    expect(tools.dir_list).toBeDefined();
  });
});
