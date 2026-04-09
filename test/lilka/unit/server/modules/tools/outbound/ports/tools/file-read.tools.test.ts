import { describe, expect, it } from 'bun:test';
import { FileReadTools } from '@/server/modules/lilka/tools/outbound/seed/tools/file-system-tools/file-read.tools';

describe('FileReadTools', () => {
  it('has file_read, file_line_count, file_stat, file_read_range, file_diff, file_list, dir_list tools', () => {
    expect(FileReadTools.file_read).toBeDefined();
    expect(FileReadTools.file_line_count).toBeDefined();
    expect(FileReadTools.file_stat).toBeDefined();
    expect(FileReadTools.file_read_range).toBeDefined();
    expect(FileReadTools.file_diff).toBeDefined();
    expect(FileReadTools.file_list).toBeDefined();
    expect(FileReadTools.dir_list).toBeDefined();
  });
});
