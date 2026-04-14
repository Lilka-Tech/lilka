import { describe, expect, it } from 'bun:test';
import { ToolService } from '@/server/lilka/tools/domain/services/tool.service';

describe('ToolService', () => {
  it('delegates queryTools with name filter to findByName', async () => {
    let capturedName: string | undefined;

    const toolsRepositoryMock = {
      findAll: async () => [],
      findById: async () => null,
      findByName: async (name: string) => {
        capturedName = name;
        return [];
      },
      findByGroupId: async () => [],
      createTool: async (data: any) => data,
      updateTool: async () => {},
      findToolByIdBare: async () => null,
      deleteTool: async () => {},
    };

    const service = new ToolService(toolsRepositoryMock as any);

    await service.queryTools({ name: 'builtin_tool' });
    expect(capturedName).toBe('builtin_tool');
  });
});
