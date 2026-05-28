import { describe, expect, it } from 'bun:test';
import { CreateMcpUseCase } from '@/server/lilka/mcps/domain/use-cases/create-mcp.use-case';

describe('CreateMcpUseCase', () => {
  it('creates an MCP without connecting', async () => {
    const useCase = new CreateMcpUseCase(
      { info: () => {} } as any,
      {
        create: async (data: any) => ({ ...data, id: 'mcp-1', tools: [] }),
      } as any,
    );

    const result = await useCase.execute({
      name: 'Test',
      transport: 'stdio',
      command: 'echo',
    } as any);

    expect(result.id).toBe('mcp-1');
    expect(result.name).toBe('Test');
  });
});
