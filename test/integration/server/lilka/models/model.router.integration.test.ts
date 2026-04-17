import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { ModelRouter } from '@/server/lilka/models/inbound/routers/model.router';
import { ModelsModule } from '@/server/lilka/models/models.module';
import { createTestApp } from '../setup';

let app: any;
let modelRouter: ModelRouter;

beforeAll(async () => {
  ({ app } = await createTestApp([ModelsModule]));
  modelRouter = app.get(ModelRouter);
});

afterAll(async () => {
  await app.close();
});

describe('ModelRouter integration', () => {
  let modelId: string;

  it('creates a model through router', async () => {
    const model = await modelRouter.createModel({
      name: 'Test Model',
      providerId: '00000000-0000-0000-0000-000000000000', // Mock id
      externalId: 'test-external-id',
      type: 'chat',
    } as any);
    expect(model.id).toBeDefined();
    modelId = model.id;
  });

  it('queries models through router', async () => {
    const models = await modelRouter.queryModels();
    expect(models.length).toBeGreaterThanOrEqual(1);
  });

  it('queries model by id through router', async () => {
    const found = await modelRouter.queryModelById({ id: modelId });
    expect(found).not.toBeNull();
    expect(found!.name).toBe('Test Model');
  });

  it('updates model through router', async () => {
    const updated = await modelRouter.updateModel({ id: modelId, name: 'Updated Model' });
    expect(updated!.name).toBe('Updated Model');
  });

  it('deletes model through router', async () => {
    const result = await modelRouter.deleteModel({ id: modelId });
    expect(result.success).toBe(true);
    const found = await modelRouter.queryModelById({ id: modelId });
    expect(found).toBeNull();
  });
});
