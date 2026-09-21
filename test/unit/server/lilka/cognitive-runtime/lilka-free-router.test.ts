import { describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import type { LanguageModelV3, LanguageModelV3StreamPart } from '@ai-sdk/provider';
import { CognitiveModelRouterService } from '@/server/lilka/cognitive-runtime/application/services/cognitive-model-router.service';
import { FreeModelPoolService } from '@/server/lilka/cognitive-runtime/application/services/free-model-pool.service';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { OAuthConnectionsRepository } from '@/server/lilka/oauth-connections/domain/repositories/oauth-connections.repository';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import type { AiPort } from '@/server/shared/modules/ai/ai.port';

const logger = { debug() {}, info() {}, warn() {}, error() {} } as any;

const UMBRELLA_ID = randomUUID();

function freeModel(id: string, name: string): ModelEntity {
  return { id, name, provider: { id: `p-${id}`, name: ProviderName.OPENROUTER }, supportsTools: true, supportsStreaming: true } as unknown as ModelEntity;
}

function umbrellaModel(): ModelEntity {
  return {
    id: UMBRELLA_ID,
    name: 'Lilka Free',
    provider: { id: 'p-free', name: ProviderName.LILKA_FREE },
    supportsTools: true,
    supportsStreaming: true,
  } as unknown as ModelEntity;
}

/** Minimal successful/failing v3 model doubles. */
function okModel(text: string): LanguageModelV3 {
  return {
    specificationVersion: 'v3',
    provider: 'test',
    modelId: 'ok',
    supportedUrls: {},
    doGenerate: async () => ({ content: [{ type: 'text', text }], finishReason: { unified: 'stop' } }) as any,
    doStream: async () => {
      const parts: LanguageModelV3StreamPart[] = [
        { type: 'text-delta', delta: text } as any,
        { type: 'finish', finishReason: { unified: 'stop' }, usage: {} } as any,
      ];
      return {
        stream: new ReadableStream({
          start(c) {
            for (const p of parts) c.enqueue(p);
            c.close();
          },
        }),
      } as any;
    },
  };
}

function failingModel(): LanguageModelV3 {
  return {
    specificationVersion: 'v3',
    provider: 'test',
    modelId: 'fail',
    supportedUrls: {},
    doGenerate: async () => {
      throw new Error('boom');
    },
    doStream: async () => {
      throw new Error('boom');
    },
  };
}

function buildRouter(opts: { poolModels: ModelEntity[]; aiByName: Record<string, LanguageModelV3> }) {
  const allModels = [umbrellaModel(), ...opts.poolModels];
  const modelsRepo = {
    find: async () => opts.poolModels,
    findOne: async ({ where }: any) => allModels.find((m) => m.id === where.id) ?? null,
  } as any;
  const acpsRepo = { find: async () => [] } as any;
  const oauth = { findAll: async () => [] } as unknown as OAuthConnectionsRepository;
  const pool = new FreeModelPoolService(logger, modelsRepo, acpsRepo, oauth);
  const ai = {
    getModelInstanceAsync: async ({ name }: { name: string }) => opts.aiByName[name] ?? okModel(`from-${name}`),
  } as unknown as AiPort;
  return new CognitiveModelRouterService(modelsRepo, ai, pool);
}

async function readAll(model: LanguageModelV3): Promise<string> {
  const { stream } = await model.doStream({} as any);
  const reader = stream.getReader();
  let out = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value.type === 'text-delta') out += (value as any).delta;
  }
  return out;
}

function freePolicy() {
  return {
    version: 1 as const,
    controller: 'generative' as const,
    routes: { generation: { engines: [{ kind: 'model' as const, id: UMBRELLA_ID }], fallbackOn: ['error' as const] } },
  };
}

describe('CognitiveModelRouterService — Lilka Free virtual model', () => {
  it('fails with a friendly message when the free pool is empty', async () => {
    const router = buildRouter({ poolModels: [], aiByName: {} });
    const model = router.createModel(freePolicy() as any, 'generation', {});
    await expect(model.doGenerate({} as any)).rejects.toThrow(/Nenhum recurso grátis configurado/);
  });

  it('delegates generation to a concrete free engine', async () => {
    const m1 = freeModel(randomUUID(), 'free-one');
    const router = buildRouter({ poolModels: [m1], aiByName: { 'free-one': okModel('hello-free') } });
    const model = router.createModel(freePolicy() as any, 'generation', {});
    expect(await readAll(model)).toBe('hello-free');
  });

  it('falls back silently to the next free engine when the first errors', async () => {
    const m1 = freeModel(randomUUID(), 'free-bad');
    const m2 = freeModel(randomUUID(), 'free-good');
    const router = buildRouter({ poolModels: [m1, m2], aiByName: { 'free-bad': failingModel(), 'free-good': okModel('recovered') } });
    const model = router.createModel(freePolicy() as any, 'generation', {});
    expect(await readAll(model)).toBe('recovered');
  });
});
