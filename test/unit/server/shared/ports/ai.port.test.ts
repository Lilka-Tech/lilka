import { describe, expect, it } from 'bun:test';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { createPinoLoggerMock } from '../../../../utils/logger.mock';

function createMockCustomFactory() {
  return {
    create: (params: any) => ({ modelId: params.modelName, provider: params.providerName }) as any,
  };
}

describe('AiPort', () => {
  it('delegates to custom factory for unsupported provider', async () => {
    const port = new AiPort(createPinoLoggerMock() as any, createMockCustomFactory() as any);

    const model = await port.getModelInstanceAsync({
      name: 'test-model',
      provider: { name: 'unknown', apiKey: '', authFields: [] },
    } as any);

    expect(model).toBeDefined();
    expect((model as any).provider).toBe('unknown');
  });

  it('creates custom OpenAI-compatible models for unknown providers with base URL', async () => {
    const port = new AiPort(createPinoLoggerMock() as any, createMockCustomFactory() as any);

    const model = await port.getModelInstanceAsync({
      name: 'test-model',
      provider: {
        name: 'unknown',
        apiKey: 'key',
        baseUrl: 'http://test',
        authFields: [{ target: 'header', name: 'x-api-key', value: 'key' }],
      },
    } as any);

    expect(model).toBeDefined();
    expect((model as any).modelId).toBe('test-model');
  });

  it('blocks an imported provider before creating a network-capable model', async () => {
    const customFactory = createMockCustomFactory();
    const port = new AiPort(createPinoLoggerMock() as any, customFactory as any);
    const model = {
      name: 'imported-model',
      provider: { name: 'unknown', apiKey: '', authFields: [], configurationRequired: true },
    } as any;

    await expect(port.getModelInstanceAsync(model)).rejects.toThrow('imported without credentials');
  });

  it('uses the OpenAI-compatible chat adapter for LM Studio reasoning streams', async () => {
    const port = new AiPort(createPinoLoggerMock() as any, createMockCustomFactory() as any);

    const model = await port.getModelInstanceAsync({
      name: 'qwen/qwen3.8-27b',
      provider: { name: ProviderName.LMSTUDIO, apiKey: '', baseUrl: 'http://127.0.0.1:1234/v1', authFields: [] },
    } as any);

    expect(model.provider).toStartWith(`${ProviderName.LMSTUDIO}.`);
  });

  it('enforces the direct transport contract for every ProviderName enum value', async () => {
    const port = new AiPort(createPinoLoggerMock() as any, createMockCustomFactory() as any);
    for (const provider of Object.values(ProviderName)) {
      const config = {
        name: 'test-model',
        provider: { name: provider, apiKey: 'test', baseUrl: 'http://localhost:8080/v1', authFields: [] },
      } as any;
      if (provider === ProviderName.REPLICATE) {
        await expect(port.getModelInstanceAsync(config)).rejects.toThrow('No such languageModel');
        continue;
      }
      if (provider === ProviderName.LILKA_FREE) {
        await expect(port.getModelInstanceAsync(config)).rejects.toThrow(
          'Lilka Free é um provedor automático. Execute-o por um agente para resolver os recursos gratuitos disponíveis.',
        );
        continue;
      }
      const model = await port.getModelInstanceAsync(config);
      expect(model).toBeDefined();
    }
  });

  it('forwards custom baseUrl to all AI SDK provider factories and preserves upstream defaults when unset', async () => {
    const port = new AiPort(createPinoLoggerMock() as any, createMockCustomFactory() as any);
    const customBaseUrl = 'http://proxy.internal:8080/custom';
    const providers = [
      ProviderName.ANTHROPIC,
      ProviderName.GOOGLE,
      ProviderName.TOGETHER,
      ProviderName.GROQ,
      ProviderName.MISTRAL,
      ProviderName.COHERE,
      ProviderName.HUGGINGFACE,
      ProviderName.GROK,
      ProviderName.DEEPSEEK,
      ProviderName.PERPLEXITY,
      ProviderName.FIREWORKS,
      ProviderName.CEREBRAS,
      ProviderName.OPENROUTER,
    ];

    const extractBaseUrl = (model: any): string => model.config?.baseURL ?? model.config?.url?.({ modelId: 'test-model', path: '/test' }) ?? '';

    for (const provider of providers) {
      const overridden = await port.getModelInstanceAsync({
        name: 'test-model',
        provider: { name: provider, apiKey: 'test-key', baseUrl: customBaseUrl, authFields: [] },
      } as any);
      expect(extractBaseUrl(overridden)).toStartWith(customBaseUrl);

      const defaultUpstream = await port.getModelInstanceAsync({
        name: 'test-model',
        provider: { name: provider, apiKey: 'test-key', baseUrl: '', authFields: [] },
      } as any);
      const upstreamUrl = extractBaseUrl(defaultUpstream);
      expect(upstreamUrl).toStartWith('https://');
      expect(upstreamUrl).not.toStartWith(customBaseUrl);
    }

    await expect(
      port.getModelInstanceAsync({
        name: 'test-model',
        provider: { name: ProviderName.REPLICATE, apiKey: 'test-key', baseUrl: customBaseUrl, authFields: [] },
      } as any),
    ).rejects.toThrow('No such languageModel');
  });

  it('returns null for Hugging Face imageModel (handled via HF Inference Router) and migrates legacy api-inference baseUrl', async () => {
    const port = new AiPort(createPinoLoggerMock() as any, createMockCustomFactory() as any);

    const imageModel = await port.getImageModelInstanceAsync({
      name: 'black-forest-labs/FLUX.1-schnell',
      provider: { name: ProviderName.HUGGINGFACE, apiKey: 'hf_test', baseUrl: 'https://router.huggingface.co/v1', authFields: [] },
    } as any);
    expect(imageModel).toBeNull();

    const languageModel = (await port.getModelInstanceAsync({
      name: 'Qwen/Qwen2.5-VL-7B-Instruct',
      provider: { name: ProviderName.HUGGINGFACE, apiKey: 'hf_test', baseUrl: 'https://api-inference.huggingface.co', authFields: [] },
    } as any)) as any;
    const resolvedUrl = languageModel.config?.url?.({ modelId: 'Qwen/Qwen2.5-VL-7B-Instruct', path: '/responses' }) ?? '';
    expect(resolvedUrl).toStartWith('https://router.huggingface.co/v1');
  });
});

it('rejects custom routes before creating any network transport', async () => {
  let invoked = false;
  const port = new AiPort(
    createPinoLoggerMock() as any,
    {
      create: async () => {
        invoked = true;
      },
    } as any,
  );
  await expect(port.getModelInstanceAsync({ name: 'My route', provider: { name: 'custom-models' } } as any)).rejects.toThrow('sequência');
  expect(invoked).toBe(false);
});
