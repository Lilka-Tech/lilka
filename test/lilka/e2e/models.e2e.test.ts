import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { ModelService } from '@/server/modules/lilka/models/domain/services/model.service';
import { ProviderService } from '@/server/modules/lilka/providers/domain/services/provider.service';
import { createE2EApp, e2eModules } from './setup';

let app: any;
let modelService: ModelService;
let providerId: string;

beforeAll(async () => {
  ({ app } = await createE2EApp([e2eModules.models, e2eModules.providers]));
  modelService = app.get(ModelService);
  const providerService = app.get(ProviderService);
  const provider = await providerService.createProvider({
    name: 'Provider',
    baseUrl: 'https://test.com',
  });
  providerId = provider.id;
});

afterAll(async () => {
  await app.close();
});

describe('Models E2E', () => {
  it('creates and queries models', async () => {
    const model = await modelService.createModel({ providerId, name: 'gpt-4' });
    expect(model.id).toBeDefined();

    const all = await modelService.queryModels();
    expect(all.length).toBeGreaterThanOrEqual(1);

    const byProvider = await modelService.queryModelsByProvider(providerId);
    expect(byProvider.length).toBeGreaterThanOrEqual(1);

    await modelService.deleteModel(model.id);
    const found = await modelService.queryModelById(model.id);
    expect(found).toBeNull();
  });
});
