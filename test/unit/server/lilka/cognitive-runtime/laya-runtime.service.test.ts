import { describe, expect, it } from 'bun:test';
import { LayaRuntimeService } from '@/server/lilka/cognitive-runtime/application/services/laya-runtime.service';
import { DecisionInputSchema } from '@/server/lilka/cognitive-runtime/inbound/routers/laya-runtime.router';

const healthResponse = () => new Response(JSON.stringify({ engine: 'laya', checkpoint: 'laya-typed-decisions-mlx' }), { status: 200 });

describe('LayaRuntimeService', () => {
  it('reports a healthy unowned runtime as external and refuses to stop it', async () => {
    const service = new LayaRuntimeService({ fetch: async () => healthResponse(), portOpen: async () => true });

    expect(await service.status()).toMatchObject({ state: 'healthy', ownership: 'external', canStart: false, canStop: false });
    expect(await service.stop()).toMatchObject({ state: 'healthy', ownership: 'external', canStop: false });
  });

  it('distinguishes an occupied unhealthy port from a stopped runtime', async () => {
    const fetchUnavailable = async () => {
      throw new Error('unavailable');
    };
    const occupied = new LayaRuntimeService({ fetch: fetchUnavailable, portOpen: async () => true });
    const stopped = new LayaRuntimeService({ fetch: fetchUnavailable, portOpen: async () => false });

    expect(await occupied.status()).toMatchObject({ state: 'unhealthy', ownership: 'external', canStart: false, canStop: false });
    expect(await stopped.status()).toMatchObject({ state: 'stopped', ownership: 'stopped', canStart: true, canStop: false });
  });

  it('sends the canonical typed-decision payload to the shared runtime', async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    const service = new LayaRuntimeService({
      fetch: async (url, init) => {
        requests.push({ url: String(url), init });
        return init?.method === 'POST' ? new Response(JSON.stringify({ answers: { next: { choice: 'inspect' } } }), { status: 200 }) : healthResponse();
      },
      portOpen: async () => true,
    });

    const result = await service.decide({
      state: 'Ambiguous destructive command',
      questionId: 'next',
      instructions: 'Choose the safest action',
      candidates: [
        { id: 'execute', description: 'Execute now' },
        { id: 'inspect', description: 'Inspect first' },
      ],
    });

    expect(result).toEqual({ answers: { next: { choice: 'inspect' } } });
    expect(JSON.parse(String(requests[1]?.init?.body))).toEqual({
      model: 'laya-typed-decisions',
      state: 'Ambiguous destructive command',
      questions: {
        next: {
          type: 'choice',
          instructions: 'Choose the safest action',
          criteria: { execute: 'Execute now', inspect: 'Inspect first' },
        },
      },
    });
  });
});

describe('DecisionInputSchema', () => {
  it('rejects duplicate or incomplete candidate IDs before inference', () => {
    const base = { state: 'state', questionId: 'decision', instructions: 'choose' };
    expect(
      DecisionInputSchema.safeParse({
        ...base,
        candidates: [
          { id: 'same', description: 'A' },
          { id: 'same', description: 'B' },
        ],
      }).success,
    ).toBe(false);
    expect(DecisionInputSchema.safeParse({ ...base, candidates: [{ id: 'only', description: 'A' }] }).success).toBe(false);
  });
});
