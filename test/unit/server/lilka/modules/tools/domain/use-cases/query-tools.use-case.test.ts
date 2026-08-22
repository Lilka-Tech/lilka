import { describe, expect, it } from 'bun:test';
import { QueryToolsUseCase } from '@/server/lilka/tools/domain/use-cases/query-tools.use-case';

describe('QueryToolsUseCase', () => {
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

    const loggerMock = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as any;

    const useCase = new QueryToolsUseCase(toolsRepositoryMock as any, loggerMock);

    await useCase.execute({ name: 'builtin_tool' });
    expect(capturedName).toBe('builtin_tool');
  });
});
