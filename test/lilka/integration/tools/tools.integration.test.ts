import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import { createTestApp, modules } from '../setup';
import { ToolService } from '@/server/modules/lilka/tools/domain/services/tool.service';

let app: any;
let service: ToolService;

beforeAll(async () => {
  ({ app } = await createTestApp([modules.tools]));
  service = app.get(ToolService);
});

afterAll(async () => {
  await app.close();
});

describe('ToolService integration', () => {
  let toolId: string;

  it('creates a tool', async () => {
    const tool = await service.createTool({
      name: 'test_tool',
      description: 'A test tool',
      source: 'custom',
      parametersSchema: { type: 'object', properties: { input: { type: 'string' } } },
    });
    expect(tool.id).toBeDefined();
    expect(tool.name).toBe('test_tool');
    toolId = tool.id;
  });

  it('queries all tools', async () => {
    const all = await service.queryTools();
    expect(all.length).toBeGreaterThanOrEqual(1);
  });

  it('queries tools with filter', async () => {
    const filtered = await service.queryTools({ source: 'custom' });
    expect(filtered.length).toBeGreaterThanOrEqual(1);
  });

  it('queries tool by id', async () => {
    const found = await service.queryToolById(toolId);
    expect(found).not.toBeNull();
    expect(found!.name).toBe('test_tool');
  });

  it('deletes a tool', async () => {
    await service.deleteTool(toolId);
    const found = await service.queryToolById(toolId);
    expect(found).toBeNull();
  });
});
