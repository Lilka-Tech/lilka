import { describe, expect, it } from 'bun:test';
import { HandoffModelPreflightService } from '@/server/lilka/handoff/application/services/handoff-model-preflight.service';
import { composeHandoffTopology } from '@/server/lilka/handoff/domain/engine/handoff-engine-composer';

function stubModelClient(id: string) {
  return {
    id,
    generateText: async () => ({ text: '' }),
    generateObject: async () => ({ object: {}, text: '' }),
  } as any;
}

function stubDecisionsClient() {
  return {
    predicate: async () => ({ value: true, probability: 0.9 }),
    choice: async () => ({ selectedId: 'a', abstained: false, confidence: 0.9 }),
    score: async () => ({ expected: 1, probabilities: {} }),
  } as any;
}

describe('HandoffModelPreflightService', () => {
  it('validates local Laya + Free-Auto, promotes healthy vision fallback when primary returns 429, and builds exact live topology', async () => {
    const fetchMock: typeof fetch = (async (url: string | URL, init?: RequestInit) => {
      const target = String(url);
      if (target === 'http://127.0.0.1:1235/health') {
        return new Response(JSON.stringify({ status: 'ok', loaded: ['typed-decisions', 'multilingual'] }), { status: 200 });
      }
      if (target === 'http://127.0.0.1:47832/free/v1/models') {
        return new Response(JSON.stringify({ data: [{ id: 'free::auto' }] }), { status: 200 });
      }
      if (target === 'https://api.kilo.ai/api/gateway/chat/completions') {
        const parsed = JSON.parse(String(init?.body ?? '{}')) as { model?: string };
        if (parsed.model === 'particle-ai/particle-1:free') {
          return new Response(JSON.stringify({ error: { message: 'rate-limited upstream' } }), { status: 429 });
        }
        return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 });
      }
      return new Response('not found', { status: 404 });
    }) as typeof fetch;

    const service = new HandoffModelPreflightService(fetchMock);
    const result = await service.validateAndSelect({
      decisions: {
        client: stubDecisionsClient(),
        modelId: 'm-laya',
        modelName: 'laya-typed-decisions',
        providerName: 'laya-local',
        endpoint: 'http://127.0.0.1:1235/v1/systemone',
        apiKey: null,
      },
      live: null,
      llmPrimary: {
        client: stubModelClient('free-auto/free::auto'),
        modelId: 'm-free-auto',
        modelName: 'free::auto',
        providerName: 'free-auto',
        baseUrl: 'http://127.0.0.1:47832/free/v1',
        apiKey: 'bridge-token',
      },
      llmFallbacks: [],
      imagePrimary: {
        client: stubModelClient('kilo-gateway/particle-ai/particle-1:free'),
        modelId: 'm-particle',
        modelName: 'particle-ai/particle-1:free',
        providerName: 'kilo-gateway',
        baseUrl: 'https://api.kilo.ai/api/gateway',
        apiKey: null,
      },
      imageFallbacks: [
        {
          client: stubModelClient('kilo-gateway/nvidia/nemotron-3.5-super-vl:free'),
          modelId: 'm-nemotron-vl',
          modelName: 'nvidia/nemotron-3.5-super-vl:free',
          providerName: 'kilo-gateway',
          baseUrl: 'https://api.kilo.ai/api/gateway',
          apiKey: null,
        },
      ],
      voiceStt: true,
      voiceTtsClient: null,
      embeddingsClient: null,
    });

    const topology = composeHandoffTopology(result.vector);
    expect(topology.topologyId).toBe('decisions_image_llm');
    expect(result.clients.llm?.id).toBe('free-auto/free::auto');
    expect(result.clients.image?.id).toBe('kilo-gateway/nvidia/nemotron-3.5-super-vl:free');
    expect(result.warnings.some((w) => w.includes('particle-ai/particle-1:free') && w.includes('429'))).toBe(true);
    expect(result.preflight.find((p) => p.piece === 'decisions')?.available).toBe(true);
    expect(result.preflight.find((p) => p.piece === 'llm')?.modelLabel).toBe('free-auto/free::auto');
    expect(result.preflight.find((p) => p.piece === 'image')?.modelLabel).toBe('kilo-gateway/nvidia/nemotron-3.5-super-vl:free');
  });

  it('drops offline local Laya and rate-limited image before start so engine composes clean llm_only topology', async () => {
    const fetchMock: typeof fetch = (async (url: string | URL) => {
      const target = String(url);
      if (target.startsWith('http://127.0.0.1:1235')) {
        throw new Error('Unable to connect (ECONNREFUSED)');
      }
      if (target === 'http://127.0.0.1:47832/free/v1/models') {
        return new Response(JSON.stringify({ data: [{ id: 'free::auto' }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: 'Rate limit exceeded' }), { status: 429 });
    }) as typeof fetch;

    const service = new HandoffModelPreflightService(fetchMock);
    const result = await service.validateAndSelect({
      decisions: {
        client: stubDecisionsClient(),
        modelId: 'm-laya',
        modelName: 'laya-typed-decisions',
        providerName: 'laya-local',
        endpoint: 'http://127.0.0.1:1235/v1/systemone',
        apiKey: null,
      },
      live: null,
      llmPrimary: {
        client: stubModelClient('free-auto/free::auto'),
        modelId: 'm-free-auto',
        modelName: 'free::auto',
        providerName: 'free-auto',
        baseUrl: 'http://127.0.0.1:47832/free/v1',
        apiKey: 'bridge-token',
      },
      llmFallbacks: [],
      imagePrimary: {
        client: stubModelClient('kilo-gateway/particle-ai/particle-1:free'),
        modelId: 'm-particle',
        modelName: 'particle-ai/particle-1:free',
        providerName: 'kilo-gateway',
        baseUrl: 'https://api.kilo.ai/api/gateway',
        apiKey: null,
      },
      imageFallbacks: [],
      voiceStt: true,
      voiceTtsClient: null,
      embeddingsClient: null,
    });

    const topology = composeHandoffTopology(result.vector);
    expect(topology.topologyId).toBe('llm_only');
    expect(result.clients.decisions).toBeNull();
    expect(result.clients.image).toBeNull();
    expect(result.clients.llm?.id).toBe('free-auto/free::auto');
    expect(result.warnings.some((w) => w.includes('laya-local/laya-typed-decisions'))).toBe(true);
    expect(result.warnings.some((w) => w.includes('particle-ai/particle-1:free'))).toBe(true);
  });

  it('rejects placeholder API keys on remote decisions providers immediately without hanging', async () => {
    let called = false;
    const fetchMock: typeof fetch = (async () => {
      called = true;
      return new Response('ok', { status: 200 });
    }) as typeof fetch;

    const service = new HandoffModelPreflightService(fetchMock);
    const result = await service.validateAndSelect({
      decisions: {
        client: stubDecisionsClient(),
        modelId: 'm-jev',
        modelName: 'jev-latest',
        providerName: 'typesafe',
        endpoint: 'https://api.typesafe.ai/v1/systemone',
        apiKey: 'e2e-key',
      },
      live: null,
      llmPrimary: null,
      llmFallbacks: [],
      imagePrimary: null,
      imageFallbacks: [],
      voiceStt: false,
      voiceTtsClient: null,
      embeddingsClient: null,
    });

    expect(called).toBe(false);
    expect(result.vector.decisions).toBe(false);
    expect(result.preflight.find((p) => p.piece === 'decisions')?.reason).toContain('inválida');
  });
});
