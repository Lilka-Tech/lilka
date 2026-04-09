import { describe, expect, it } from 'bun:test';
import { FileOpsTools } from '@/server/modules/lilka/tools/outbound/seed/tools/file-system-tools/file-ops.tools';

describe('FileOpsTools', () => {
  it('has file_delete, file_move, file_copy, file_rename tools', () => {
    expect(FileOpsTools.file_delete).toBeDefined();
    expect(FileOpsTools.file_move).toBeDefined();
    expect(FileOpsTools.file_copy).toBeDefined();
    expect(FileOpsTools.file_rename).toBeDefined();
    expect(FileOpsTools.file_search).toBeDefined();
    expect(FileOpsTools.file_find).toBeDefined();
  });
});
