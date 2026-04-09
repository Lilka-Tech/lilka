import { describe, expect, it } from 'bun:test';
import { ToolRouter } from '@/server/modules/lilka/tools/inbound/routers/tool.router';

describe('ToolRouter', () => {
  it('delegates queryTools to service', async () => {
    const tools = [{ id: '1', name: 'file_read' }] as any[];

    const router = new ToolRouter({
      queryTools: async () => tools,
    } as any);

    const result = await router.queryTools();
    expect(result).toEqual(tools);
  });
});
