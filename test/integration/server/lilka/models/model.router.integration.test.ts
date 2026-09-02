import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { getRepositoryToken } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { ModelRouter } from '@/server/lilka/models/inbound/routers/model.router';
import { ModelsModule } from '@/server/lilka/models/models.module';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { createTestApp, modules } from '../setup';

let app: any;
let modelRouter: ModelRouter;
let providerId: UUID;

beforeAll(async () => {
  ({ app } = await createTestApp([modules.providers, ModelsModule]));
  modelRouter = app.get(ModelRouter);

  const providerRepo = app.get(getRepositoryToken(ProviderEntity)) as Repository<ProviderEntity>;
  const provider = await providerRepo.save(
    providerRepo.create({
      name: 'test-provider',
      baseUrl: 'https://api.test.com/v1',
      billingMode: ProviderBillingMode.METERED,
    }),
  );
  providerId = provider.id as UUID;
});

afterAll(async () => {
  await app.close();
});

describe('ModelRouter integration', () => {
  let modelId: UUID;

  it('creates a model through router', async () => {
    const model = await modelRouter.createModel({
      name: 'Test Model',
      providerId,
      externalId: 'test-external-id',
      type: 'chat',
    } as any);
    expect(model.id).toBeDefined();
    modelId = model.id as UUID;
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

  it('estimates cost through router', async () => {
    // Update the model to have prices first
    await modelRouter.updateModel({ id: modelId, pricePerMTokensIn: 10, pricePerMTokensOut: 20 });

    const cost = await modelRouter.estimateCost({
      id: modelId,
      inputTokens: 100000,
      outputTokens: 50000,
    });

    expect(cost).toEqual({ status: 'calculated', amountUsd: 2 });
  });

  it('deletes model through router', async () => {
    const result = await modelRouter.deleteModel({ id: modelId });
    expect(result.success).toBe(true);
    const found = await modelRouter.queryModelById({ id: modelId });
    expect(found).toBeNull();
  });
});
