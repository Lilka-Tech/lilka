import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { ModelService } from '@/server/lilka/models/domain/services/model.service';
import { ProviderService } from '@/server/lilka/providers/domain/services/provider.service';
import { ProviderName } from '@/server/shared/domain/enums/provider-name.enum';
import { createTestApp, modules } from '../setup';

let app: any;
let modelService: ModelService;
let providerService: ProviderService;
let providerId: string;

beforeAll(async () => {
  ({ app } = await createTestApp([modules.providers, modules.models]));
  modelService = app.get(ModelService);
  providerService = app.get(ProviderService);

  const provider = await providerService.createProvider({
    name: ProviderName.OPENAI,
    baseUrl: 'https://api.test.com',
  });
  providerId = provider.id;
});

afterAll(async () => {
  await app.close();
});

describe('ModelService integration', () => {
  let modelId: string;

  it('creates a model', async () => {
    const model = await modelService.createModel({
      providerId,
      name: 'gpt-4',
      supportsTools: true,
      supportsStreaming: true,
    });
    expect(model.id).toBeDefined();
    expect(model.name).toBe('gpt-4');
    modelId = model.id;
  });

  it('queries all models with provider relation', async () => {
    const all = await modelService.queryModels();
    expect(all.length).toBeGreaterThanOrEqual(1);
    expect(all[0].provider).toBeDefined();
  });

  it('queries models by provider', async () => {
    const models = await modelService.queryModelsByProvider(providerId);
    expect(models.length).toBeGreaterThanOrEqual(1);
  });

  it('queries model by id', async () => {
    const found = await modelService.queryModelById(modelId);
    expect(found).not.toBeNull();
    expect(found!.name).toBe('gpt-4');
  });

  it('syncs provider models', async () => {
    const result = await modelService.syncProviderModels(providerId, ['gpt-4', 'gpt-3.5-turbo']);
    expect(result.created).toBeGreaterThanOrEqual(0);
  });

  it('deletes a model', async () => {
    await modelService.deleteModel(modelId);
    const found = await modelService.queryModelById(modelId);
    expect(found).toBeNull();
  });
});
