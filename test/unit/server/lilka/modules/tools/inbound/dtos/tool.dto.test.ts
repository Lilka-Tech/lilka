import { describe, expect, it } from 'bun:test';
import { ToolResponseSchema } from '@/server/lilka/tools/inbound/dtos/tool.dto';

describe('Tool DTOs', () => {
  it('validates ToolSchema', () => {
    const result = ToolResponseSchema.safeParse({
      id: '550e8400-e29b-41d4-a716-446655440000',
      name: 'file_read',
      description: 'Read a file',
      source: 'file-read.tools.ts',
    });
    expect(result.success).toBe(true);
  });
});
