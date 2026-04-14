import { describe, expect, it } from 'bun:test';
import { FileWriteTools } from '@/server/lilka/tools/outbound/registry/tools/file-system-tools/file-write.config';

describe('FileWriteTools', () => {
  it('has file_write, file_create, file_append, file_replace_text tools', () => {
    expect(FileWriteTools.file_write).toBeDefined();
    expect(FileWriteTools.file_create).toBeDefined();
    expect(FileWriteTools.file_append).toBeDefined();
    expect(FileWriteTools.file_replace_text).toBeDefined();
  });
});
