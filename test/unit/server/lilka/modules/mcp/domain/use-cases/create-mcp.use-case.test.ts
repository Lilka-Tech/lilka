import { describe, expect, it } from 'bun:test';
import { CreateMcpUseCase } from '@/server/lilka/mcp/domain/use-cases/create-mcp.use-case';

describe('CreateMcpUseCase', () => {
  it('creates and connects an MCP', async () => {
    let connectedMcp: any;
    const publishedEvents: Array<{ type: string; payload: unknown }> = [];

    const useCase = new CreateMcpUseCase(
      {
        createDraft: (data: any) => data,
        save: async (data: any) => ({ ...data, id: 'mcp-1' }),
      } as any,
      {
        execute: async (mcp: any) => {
          connectedMcp = mcp;
          return { success: true };
        },
      } as any,
      {
        publish: (type: string, payload: unknown) => {
          publishedEvents.push({ type, payload });
        },
      } as any,
      { info: () => {} } as any,
    );

    const result = await useCase.execute({
      name: 'Test',
      transport: 'stdio',
      command: 'echo',
    } as any);

    expect(connectedMcp.name).toBe('Test');
    expect(result.mcp.id).toBe('mcp-1');
    expect(result.connect.success).toBe(true);
    expect(publishedEvents[0].type).toBe('mcp.created');
  });
});
