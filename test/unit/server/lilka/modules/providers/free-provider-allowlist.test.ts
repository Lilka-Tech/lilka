import { describe, expect, it } from 'bun:test';
import {
  FREE_API_PROVIDER_INFO,
  FREE_TIER_API_PROVIDERS,
  isFreeModel,
  isFreeTierApiProvider,
} from '@/server/lilka/providers/domain/services/free-provider-allowlist.config';
import { filterFreeCatalogPayload, getFreeProviderCatalogRule } from '@/server/lilka/providers/domain/services/free-provider-catalog.config';
import { buildFreeResourcePool } from '@/server/lilka/providers/domain/services/free-resource-pool';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

describe('free-provider-allowlist', () => {
  it('classifies the 22 curated remote HTTP free API tiers and excludes local, paid and removed providers', () => {
    expect(FREE_TIER_API_PROVIDERS).toHaveLength(22);
    expect(FREE_API_PROVIDER_INFO).toHaveLength(22);
    expect(FREE_API_PROVIDER_INFO.filter((info) => info.keyless).map((info) => info.provider)).toEqual([ProviderName.KILO_GATEWAY, ProviderName.OVHCLOUD]);
    expect(FREE_API_PROVIDER_INFO.filter((info) => !info.keyless)).toHaveLength(20);

    for (const provider of FREE_TIER_API_PROVIDERS) {
      expect(isFreeTierApiProvider(provider)).toBe(true);
    }
    expect(isFreeTierApiProvider('GROQ')).toBe(true); // case-insensitive
    expect(isFreeTierApiProvider(ProviderName.OPENAI)).toBe(false);
    expect(isFreeTierApiProvider(ProviderName.ANTHROPIC)).toBe(false);
    expect(isFreeTierApiProvider(ProviderName.GOOGLE)).toBe(false);
    expect(isFreeTierApiProvider(ProviderName.OPENCODE)).toBe(false);
    expect(isFreeTierApiProvider(ProviderName.CEREBRAS)).toBe(false);
    expect(isFreeTierApiProvider(ProviderName.SAMBANOVA)).toBe(false);
    expect(isFreeTierApiProvider(ProviderName.HUGGINGFACE)).toBe(false);
    expect(isFreeTierApiProvider(ProviderName.OLLAMA)).toBe(false);
    expect(isFreeTierApiProvider(ProviderName.LMSTUDIO)).toBe(false);
    expect(isFreeTierApiProvider(ProviderName.LLAMACPP)).toBe(false);
    expect(isFreeTierApiProvider(ProviderName.VLLM)).toBe(false);
    expect(isFreeTierApiProvider('github-copilot-account')).toBe(false);
    expect(isFreeTierApiProvider('openai-account')).toBe(false);
    expect(isFreeTierApiProvider(undefined)).toBe(false);
  });

  describe('isFreeModel', () => {
    it('is free when the provider is an exclusive free tier regardless of price', () => {
      expect(isFreeModel({ provider: { name: ProviderName.GROQ } })).toBe(true);
      expect(isFreeModel({ provider: { name: ProviderName.GROQ }, pricePerMTokensIn: 5, pricePerMTokensOut: 5 })).toBe(true);
      expect(isFreeModel({ provider: { name: ProviderName.FREEINFERENCE }, name: 'llama-3.3-70b' })).toBe(true);
      expect(isFreeModel({ provider: { name: ProviderName.KIMCHI }, name: 'kimchi-coder' })).toBe(true);
      expect(isFreeModel({ provider: { name: ProviderName.POOLSIDE }, name: 'malibu' })).toBe(true);
      expect(isFreeModel({ provider: { name: ProviderName.GONKA }, name: 'gonka-chat' })).toBe(true);
    });

    it('matches curated allowlist models for mixed-catalog free-tier providers while blocking paid models', () => {
      expect(isFreeModel({ provider: { name: ProviderName.MISTRAL }, name: 'codestral-latest' })).toBe(true);
      expect(isFreeModel({ provider: { name: ProviderName.MISTRAL }, name: 'mistral-large-latest', pricePerMTokensIn: 3, pricePerMTokensOut: 6 })).toBe(false);
      expect(isFreeModel({ provider: { name: ProviderName.MISTRAL }, name: 'mistral-large-latest' })).toBe(false);
      expect(isFreeModel({ provider: { name: ProviderName.MISTRAL }, name: 'mistral-large-latest', pricePerMTokensIn: 0, pricePerMTokensOut: 0 })).toBe(true);
      expect(isFreeModel({ provider: { name: ProviderName.NVIDIA_NIM }, name: 'moonshotai/kimi-k3.1-pro' })).toBe(true);
      expect(isFreeModel({ provider: { name: ProviderName.NVIDIA_NIM }, name: 'some-unlisted-model' })).toBe(false);
      expect(isFreeModel({ provider: { name: ProviderName.COHERE }, name: 'command-a-03-2025' })).toBe(true);
      expect(isFreeModel({ provider: { name: ProviderName.ZAI }, name: 'glm-4.7-flash' })).toBe(true);
      expect(isFreeModel({ provider: { name: ProviderName.CLOUDFLARE }, name: '@cf/openai/gpt-oss-120b' })).toBe(true);
      expect(isFreeModel({ provider: { name: ProviderName.OVHCLOUD }, name: 'Qwen3.5-397B-A17B' })).toBe(true);
    });

    it('strictly excludes non-curated, local and umbrella providers even when reported price is zero', () => {
      expect(isFreeModel({ provider: { name: ProviderName.OPENAI }, pricePerMTokensIn: 0, pricePerMTokensOut: 0 })).toBe(false);
      expect(isFreeModel({ provider: { name: ProviderName.GOOGLE }, pricePerMTokensIn: 0, pricePerMTokensOut: 0 })).toBe(false);
      expect(isFreeModel({ provider: { name: ProviderName.OLLAMA }, name: 'llama3.3', pricePerMTokensIn: 0, pricePerMTokensOut: 0 })).toBe(false);
      expect(isFreeModel({ provider: { name: ProviderName.LMSTUDIO }, name: 'qwen-local', pricePerMTokensIn: 0, pricePerMTokensOut: 0 })).toBe(false);
      expect(isFreeModel({ provider: { name: ProviderName.LILKA_FREE }, pricePerMTokensIn: 0, pricePerMTokensOut: 0 })).toBe(false);
      expect(isFreeModel({ provider: { name: ProviderName.OPENAI }, pricePerMTokensIn: 3, pricePerMTokensOut: 6 })).toBe(false);
      expect(isFreeModel({ provider: null })).toBe(false);
      expect(isFreeModel({})).toBe(false);
    });
  });

  it('includes only free OpenRouter variants even with a paid-capable API key', () => {
    expect(isFreeModel({ name: 'vendor/model:free', provider: { name: ProviderName.OPENROUTER } })).toBe(true);
    expect(isFreeModel({ name: 'openrouter/free', provider: { name: ProviderName.OPENROUTER } })).toBe(true);
    expect(isFreeModel({ name: 'vendor/paid', provider: { name: ProviderName.OPENROUTER }, pricePerMTokensIn: 3 })).toBe(false);
    expect(isFreeModel({ name: 'vendor/unknown', provider: { name: ProviderName.OPENROUTER } })).toBe(false);
    expect(
      isFreeModel({
        name: 'meta-llama/llama-3.3-70b-instruct',
        openRouterId: 'meta-llama/llama-3.3-70b-instruct',
        provider: { name: ProviderName.OPENROUTER },
        pricePerMTokensIn: 0,
        pricePerMTokensOut: 0,
      }),
    ).toBe(true);
  });

  it('filters remote provider catalogs strictly to $0 chat models including ZenMux pricings, OpenCode Zen nested tools/systemone and suffix-free pricing checks', () => {
    expect(
      filterFreeCatalogPayload(ProviderName.OPENCODE_ZEN, {
        data: [
          {
            id: 'big-pickle',
            cost: { text: { input: { price: 0 }, output: { price: 0 } } },
            capabilities: { tools: { supported: true } },
            context_length: 200000,
          },
          { id: 'no-tools-bool', cost: { text: { input: { price: 0 }, output: { price: 0 } } }, capabilities: { tools: false } },
          { id: 'no-tools-nested', cost: { text: { input: { price: 0 }, output: { price: 0 } } }, capabilities: { tools: { supported: false } } },
          {
            id: 'systemone-only',
            cost: { text: { input: { price: 0 }, output: { price: 0 } } },
            capabilities: { tools: { supported: true } },
            recommended_api: 'systemone',
          },
          { id: 'paid-model', cost: { text: { input: { price: 0.5 }, output: { price: 1.5 } } }, capabilities: { tools: true } },
        ],
      }),
    ).toEqual([{ id: 'big-pickle', contextWindow: 200000 }]);

    expect(
      filterFreeCatalogPayload(ProviderName.KILO_GATEWAY, {
        data: [
          { id: 'kilo-auto/free', pricing: { prompt: '0', completion: '0' }, context_length: 131072 },
          { id: 'paid/model', pricing: { prompt: '0.001', completion: '0.002' } },
          { id: 'hidden-fee/model', pricing: { prompt: '0', completion: '0', request: '0.01' } },
          { id: 'embed-free', pricing: { prompt: '0', completion: '0' } },
        ],
      }),
    ).toEqual([{ id: 'kilo-auto/free', contextWindow: 131072 }]);

    expect(
      filterFreeCatalogPayload(ProviderName.ZENMUX, {
        data: [
          {
            id: 'zenmux-free-chat',
            pricings: { prompt: [{ value: 0 }], completion: [{ value: 0 }] },
            context_length: 128000,
          },
          {
            id: 'zenmux-paid-tier',
            pricings: { prompt: [{ value: 0 }, { value: 0.25 }], completion: [{ value: 0 }] },
          },
          { id: 'zenmux-missing-tiers', pricings: { prompt: [], completion: [{ value: 0 }] } },
        ],
      }),
    ).toEqual([{ id: 'zenmux-free-chat', contextWindow: 128000 }]);

    expect(
      filterFreeCatalogPayload(ProviderName.FREEAI, {
        data: [
          { id: 'free-model', free: true },
          { id: 'paid-flagged-free', free: true, pricing: { prompt: '0.1', completion: '0.2' } },
          { id: 'paid-model', free: false },
        ],
      }),
    ).toEqual([{ id: 'free-model', contextWindow: undefined }]);

    expect(
      filterFreeCatalogPayload(ProviderName.ANYROUTER, {
        data: [
          { id: 'anyrouter/free' },
          { id: 'vendor/model:free', pricing: { prompt: '0', completion: '0' } },
          { id: 'vendor/misleading:free', pricing: { prompt: '0.5', completion: '1' } },
          { id: 'vendor/paid' },
        ],
      }),
    ).toEqual([
      { id: 'anyrouter/free', contextWindow: undefined },
      { id: 'vendor/model:free', contextWindow: undefined },
    ]);

    expect(
      filterFreeCatalogPayload(ProviderName.ROUTEWAY, {
        data: [
          {
            id: 'gemma-4-26b-a4b-it-chimerax:free',
            context_length: 62000,
            pricing: {
              input: { unit: '1M tokens', price_per_million_t: 0.0 },
              output: { unit: '1M tokens', price_per_million_t: 0.0 },
              caching: { read: { unit: '1M tokens', price_per_million_t: 0.0 } },
            },
          },
          {
            id: 'vendor/nested-paid:free',
            pricing: {
              input: { unit: '1M tokens', price_per_million_t: 0.05 },
              output: { unit: '1M tokens', price_per_million_t: 0.0 },
            },
          },
          {
            id: 'vendor/nested-missing:free',
            pricing: {
              input: { unit: '1M tokens' },
              output: { unit: '1M tokens', price_per_million_t: 0.0 },
            },
          },
        ],
      }),
    ).toEqual([{ id: 'gemma-4-26b-a4b-it-chimerax:free', contextWindow: 62000 }]);

    expect(getFreeProviderCatalogRule(ProviderName.OPENCODE_ZEN)?.modelsAuth).toBe(false);
    expect(getFreeProviderCatalogRule(ProviderName.NVIDIA_NIM)?.publicModelsCatalog).toBe(true);
    expect(getFreeProviderCatalogRule(ProviderName.NVIDIA_NIM)?.probeModel).toBe('nvidia/nemotron-3.5-lightning-30b-a3b');
    expect(getFreeProviderCatalogRule(ProviderName.VAAYA)?.probeModel).toBe('vaaya/free');
    expect(getFreeProviderCatalogRule(ProviderName.ZENMUX)?.probeModel).toBe('z-ai/glm-4.7-flash-free');
    expect(getFreeProviderCatalogRule(ProviderName.ANYROUTER)?.probeModel).toBe('anyrouter/free');
  });

  it('builds a strictly remote HTTP pool: includes keyless/keyed free providers and excludes local, non-curated and unconfigured template URLs', () => {
    const pool = buildFreeResourcePool([
      {
        id: 'm-kilo',
        name: 'kilo-auto/free',
        interactionKind: 'generative',
        pricePerMTokensIn: 0,
        pricePerMTokensOut: 0,
        provider: { name: ProviderName.KILO_GATEWAY, baseUrl: 'https://api.kilo.ai/api/gateway', apiKey: '' },
      },
      {
        id: 'm-ovh',
        name: 'Qwen3.5-397B-A17B',
        interactionKind: 'generative',
        provider: { name: ProviderName.OVHCLOUD, baseUrl: 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1', apiKey: '' },
      },
      {
        id: 'm-cf-unconfigured',
        name: '@cf/openai/gpt-oss-120b',
        interactionKind: 'generative',
        provider: {
          name: ProviderName.CLOUDFLARE,
          baseUrl: 'https://api.cloudflare.com/client/v4/accounts/YOUR_ACCOUNT_ID/ai/v1',
          apiKey: 'cf-token',
        },
      },
      {
        id: 'm-cf-ready',
        name: '@cf/openai/gpt-oss-120b',
        interactionKind: 'generative',
        provider: {
          name: ProviderName.CLOUDFLARE,
          baseUrl: 'https://api.cloudflare.com/client/v4/accounts/acc12345678/ai/v1',
          apiKey: 'cf-token',
        },
      },
      {
        id: 'm-ollama-local',
        name: 'llama3.3',
        interactionKind: 'generative',
        pricePerMTokensIn: 0,
        pricePerMTokensOut: 0,
        provider: { name: ProviderName.OLLAMA, baseUrl: 'http://localhost:11434/v1', apiKey: '' },
      },
      {
        id: 'm-openai-zero',
        name: 'gpt-zero',
        interactionKind: 'generative',
        pricePerMTokensIn: 0,
        pricePerMTokensOut: 0,
        provider: { name: ProviderName.OPENAI, baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-test' },
      },
    ] as never[]);

    expect(pool.map((entry) => entry.id)).toEqual(['m-cf-ready', 'm-kilo', 'm-ovh']);
    expect(pool.every((entry) => entry.type === 'model')).toBe(true);
  });
});
