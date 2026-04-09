import { describe, expect, it } from 'bun:test';
import { ToolService } from '@/server/modules/lilka/tools/domain/services/tool.service';

describe('ToolService', () => {
  it('queries tools with optional filter', async () => {
    let capturedArgs: any;

    const service = new ToolService({
      find: async (args: any) => {
        capturedArgs = args;
        return [];
      },
      findOne: async () => null,
      create: (data: any) => data,
      save: async (data: any) => data,
      delete: async () => ({ affected: 0 }),
    } as any);

    await service.queryTools({ source: 'builtin' });
    expect(capturedArgs.where.source).toBe('builtin');
  });
});
