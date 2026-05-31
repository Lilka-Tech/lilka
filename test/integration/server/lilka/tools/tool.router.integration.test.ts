import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { ToolRouter } from '@/server/lilka/tools/inbound/routers/tool.router';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { createTestApp } from '../setup';

let app: any;
let toolRouter: ToolRouter;

beforeAll(async () => {
  ({ app } = await createTestApp([ToolsModule]));
  toolRouter = app.get(ToolRouter);
});

afterAll(async () => {
  await app.close();
});

describe('ToolRouter integration', () => {
  it('queries tools through router', async () => {
    const tools = await toolRouter.queryTools();
    // Tools are synced by ToolBootstrapService on bootstrap unless overridden in createTestApp
    expect(tools).toBeDefined();
  });

  it('queries tool by id through router', async () => {
    const tools = await toolRouter.queryTools();
    if (tools.length > 0) {
      const found = await toolRouter.queryToolById(tools[0].id);
      expect(found).not.toBeNull();
      expect(found!.id).toBe(tools[0].id);
    }
  });
});
