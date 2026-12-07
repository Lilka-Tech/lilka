import { expect, test } from 'bun:test';
import { generateText } from 'ai';
import { admittedLanguageModel, ExecutionAdmission } from '@/server/lilka/messages/domain/services/execution-admission';
import { RouterModelFactory } from '@/server/lilka/models/domain/services/router-model.factory';
import { CustomOpenAiCompatibleProviderFactory } from '@/server/shared/modules/ai/custom-openai.port';
import { startModelFixture } from '../../fixtures/model-http';

test('SC37 Router concrete candidates respect cap one without a composite-lease deadlock and preserve the final decision', async () => {
  const prompt = 'ROUTER_ADMISSION_REPRO';
  const fixture = await startModelFixture({
    scenario: {
      id: 'router-admission-repro',
      dispatch: 'matched',
      turns: [
        ...['a', 'b'].map((letter) => ({
          id: `candidate-${letter}`,
          match: { model: `router-candidate-${letter}`, lastUserMessage: prompt },
          expect: { model: `router-candidate-${letter}`, lastUserMessage: prompt, stream: false },
          chunks: [{ barrier: `candidate-${letter}-held` }, { text: `ROUTER_${letter.toUpperCase()}_RESULT` }],
        })),
        {
          id: 'decision',
          match: { model: 'router-decision', after: ['candidate-a', 'candidate-b'] },
          expect: {
            model: 'router-decision',
            stream: false,
            validate(request) {
              if (!['ROUTER_A_RESULT', 'ROUTER_B_RESULT', prompt].every((value) => JSON.stringify(request.messages).includes(value)))
                throw new Error('ROUTER_DECISION_EVIDENCE_MISSING');
            },
          },
          chunks: [{ text: JSON.stringify({ action: 'select', candidateIds: ['candidate-1'] }) }],
        },
      ],
    },
  });
  try {
    const ids = ['10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000003'];
    const provider = { id: '20000000-0000-4000-8000-000000000001', name: 'router-fixture', baseUrl: fixture.baseUrl, apiKey: 'fixture-only', authFields: [] };
    const concrete = ids.map((id, index) => ({
      id,
      name: index === 2 ? 'router-decision' : `router-candidate-${index ? 'b' : 'a'}`,
      provider,
      interactionKind: 'generative',
      contextWindow: 32768,
    }));
    const config = {
      version: 1,
      candidates: ids.slice(0, 2).map((id) => ({ type: 'model', id })),
      decisionModel: { type: 'model', id: ids[2] },
      mode: 'select',
      criteria: 'Choose the deterministic first result.',
      timeoutMs: 5000,
      decisionTimeoutMs: 5000,
      maxOutputTokens: 256,
    };
    const router = { id: '30000000-0000-4000-8000-000000000001', name: 'router', routerConfig: config };
    const factory = new RouterModelFactory({ findById: async () => router, findByIds: async () => concrete } as never);
    const adapter = new CustomOpenAiCompatibleProviderFactory();
    const model = await factory.resolve({ id: router.id } as never, (input) =>
      adapter.create({
        modelName: input.name,
        providerName: input.provider.name,
        baseUrl: input.provider.baseUrl,
        apiKey: input.provider.apiKey,
        authFields: [],
      }),
    );
    const admission = new ExecutionAdmission({ desktop: 1, team: 1, provider: 1, queued: 8 });
    const result = generateText({
      model: admittedLanguageModel(model as object, { team: 'root', provider: 'custom-model-router' }, admission) as never,
      prompt,
      maxRetries: 0,
    });
    await fixture.waitForEvent((event) => event.turnId === 'candidate-a' && event.type === 'barrier', { timeoutMs: 2000 });
    expect(fixture.events.filter((event) => event.type === 'accepted')).toHaveLength(1);
    expect(admission.snapshot().running).toBe(1);
    expect(admission.snapshot().providers).toEqual({ [provider.id]: 1 });
    fixture.releaseBarrier('candidate-a-held');
    await fixture.waitForEvent((event) => event.turnId === 'candidate-b' && event.type === 'barrier', { timeoutMs: 2000 });
    expect(fixture.events.filter((event) => event.type === 'accepted')).toHaveLength(2);
    expect(fixture.events.filter((event) => event.type === 'completed')).toHaveLength(1);
    fixture.releaseBarrier('candidate-b-held');
    expect((await result).text).toBe('ROUTER_A_RESULT');
    fixture.assertComplete();
    let active = 0,
      peak = 0;
    for (const event of fixture.events) {
      if (event.type === 'accepted') peak = Math.max(peak, ++active);
      if (event.type === 'completed') active--;
    }
    expect(peak).toBe(1);
    expect(fixture.events.filter((event) => event.type === 'accepted')).toHaveLength(3);
    expect(admission.snapshot().running).toBe(0);
  } finally {
    await fixture.close();
  }
});

async function synthesisRouter(fixture: any, closedDecision = false) {
  const ids = Array.from({ length: 4 }, (_, i) => `11000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`);
  const providerIds = ['21000000-0000-4000-8000-000000000001', '21000000-0000-4000-8000-000000000002', '21000000-0000-4000-8000-000000000003'];
  const names = ['candidate-a', 'candidate-b', 'judge', 'synthesis'];
  const concrete = ids.map((id, index) => ({
    id,
    name: names[index],
    provider: { id: providerIds[Math.max(0, index - 1)], name: 'router-fixture', baseUrl: fixture.baseUrl, apiKey: 'fixture-only', authFields: [] },
    interactionKind: 'generative',
    contextWindow: 32768,
  }));
  if (closedDecision) {
    concrete[2].interactionKind = 'choice';
    concrete[2].provider.name = 'typesafe';
  }
  const config = {
    version: 1,
    candidates: ids.slice(0, 2).map((id) => ({ type: 'model', id })),
    decisionModel: { type: 'model', id: ids[2] },
    synthesisModel: { type: 'model', id: ids[3] },
    mode: 'synthesize',
    criteria: 'Use both deterministic candidate results.',
    timeoutMs: 5000,
    decisionTimeoutMs: 5000,
    maxOutputTokens: 256,
  };
  const router = { id: '31000000-0000-4000-8000-000000000001', name: 'synthesis-router', routerConfig: config };
  const factory = new RouterModelFactory({ findById: async () => router, findByIds: async () => concrete } as never);
  const adapter = new CustomOpenAiCompatibleProviderFactory();
  const model = await factory.resolve({ id: router.id } as never, (input) =>
    adapter.create({
      modelName: input.name,
      providerName: input.provider.name,
      baseUrl: input.provider.baseUrl,
      apiKey: input.provider.apiKey,
      authFields: [],
    }),
  );
  return { model, providerIds };
}

test('SC37 every concrete candidate, generative judge and streaming synthesis owns the actual provider lease at cap one', async () => {
  const { streamText } = await import('ai');
  const prompt = 'ROUTER_SYNTHESIS_BOUNDARIES';
  const fixture = await startModelFixture({
    scenario: {
      id: 'router-synth-boundaries',
      dispatch: 'matched',
      turns: [
        ...['a', 'b'].map((letter) => ({
          id: `candidate-${letter}`,
          match: { model: `candidate-${letter}` },
          expect: { model: `candidate-${letter}`, stream: false, lastUserMessage: prompt },
          chunks: [{ barrier: `held-${letter}` }, { text: `RESULT_${letter}` }],
        })),
        {
          id: 'judge',
          match: { model: 'judge', after: ['candidate-a', 'candidate-b'] },
          expect: {
            model: 'judge',
            stream: false,
            validate(request) {
              if (!['RESULT_a', 'RESULT_b'].every((value) => JSON.stringify(request.messages).includes(value))) throw Error('JUDGE_MISSING_DRAFT');
            },
          },
          chunks: [{ barrier: 'held-judge' }, { text: JSON.stringify({ action: 'synthesize', candidateIds: ['candidate-1', 'candidate-2'] }) }],
        },
        {
          id: 'synthesis',
          match: { model: 'synthesis', after: ['judge'] },
          expect: {
            model: 'synthesis',
            stream: true,
            validate(request) {
              if (!['RESULT_a', 'RESULT_b', prompt].every((value) => JSON.stringify(request.messages).includes(value)) || request.tools?.length)
                throw Error('SYNTHESIS_INVALID_CONTEXT');
            },
          },
          chunks: [{ barrier: 'held-synthesis' }, { text: 'FINAL_ROUTER_SYNTHESIS' }],
        },
      ],
    },
  });
  try {
    const { model, providerIds } = await synthesisRouter(fixture);
    const admission = new ExecutionAdmission({ desktop: 1, team: 1, provider: 1, queued: 8 });
    const response = streamText({
      model: admittedLanguageModel(model as object, { team: 'root-synth', provider: 'custom-composite' }, admission) as never,
      prompt,
      maxRetries: 0,
    });
    const final = response.text;
    for (const [turn, provider] of [
      ['candidate-a', providerIds[0]],
      ['candidate-b', providerIds[0]],
      ['judge', providerIds[1]],
      ['synthesis', providerIds[2]],
    ]) {
      await fixture.waitForEvent((event) => event.type === 'barrier' && event.turnId === turn, { timeoutMs: 2000 });
      expect(admission.snapshot().running).toBe(1);
      expect(admission.snapshot().providers).toEqual({ [provider]: 1 });
      fixture.releaseBarrier(turn === 'candidate-a' ? 'held-a' : turn === 'candidate-b' ? 'held-b' : `held-${turn}`);
    }
    expect(await final).toBe('FINAL_ROUTER_SYNTHESIS');
    fixture.assertComplete();
    expect(admission.snapshot().running).toBe(0);
  } finally {
    await fixture.close();
  }
});

test('SC37 cancel while a second concrete Router engine is queued never sends that engine, judge or synthesis', async () => {
  const prompt = 'ROUTER_CANCEL_QUEUED_ENGINE';
  const fixture = await startModelFixture({
    scenario: {
      id: 'router-cancel-queued-engine',
      dispatch: 'matched',
      turns: [
        {
          id: 'candidate-a',
          match: { model: 'candidate-a' },
          expect: { model: 'candidate-a', lastUserMessage: prompt, stream: false },
          chunks: [{ barrier: 'held-until-abort' }, { text: 'FORBIDDEN_AFTER_CANCEL' }],
          expectedOutcome: 'cancelled',
        },
      ],
    },
  });
  try {
    const { model, providerIds } = await synthesisRouter(fixture);
    const admission = new ExecutionAdmission({ desktop: 1, team: 1, provider: 1, queued: 8 });
    const controller = new AbortController();
    const result = generateText({
      model: admittedLanguageModel(model as object, { team: 'root-cancel', provider: 'custom-composite' }, admission) as never,
      prompt,
      maxRetries: 0,
      abortSignal: controller.signal,
    });
    // Observe rejection immediately; the provider stream may reject before this test continuation.
    const settled = result.then(
      (value) => ({ value, error: null }),
      (error) => ({ value: null, error }),
    );
    await fixture.waitForEvent((event) => event.type === 'barrier' && event.turnId === 'candidate-a', { timeoutMs: 2000 });
    expect(admission.snapshot().running).toBe(1);
    expect(admission.snapshot().queued).toBe(1);
    expect(admission.snapshot().providers).toEqual({ [providerIds[0]]: 1 });
    controller.abort(new Error('explicit-router-cancel'));
    expect((await settled).error).toBeTruthy();
    await fixture.waitForEvent((event) => event.type === 'cancelled' && event.turnId === 'candidate-a');
    fixture.releaseBarrier('held-until-abort');
    await new Promise((resolve) => setTimeout(resolve, 20));
    fixture.assertComplete();
    expect(fixture.events.filter((event) => event.type === 'accepted')).toHaveLength(1);
    expect(admission.snapshot().running).toBe(0);
    expect(admission.snapshot().pending).toBe(0);
  } finally {
    await fixture.close();
  }
});

test('SC37 cancelling the composite response reader fences queued engines even without an external AbortSignal', async () => {
  const prompt = 'ROUTER_READER_CANCEL';
  const fixture = await startModelFixture({
    scenario: {
      id: 'router-reader-cancel',
      dispatch: 'matched',
      turns: [
        {
          id: 'candidate-a',
          match: { model: 'candidate-a' },
          expect: { model: 'candidate-a', lastUserMessage: prompt, stream: false },
          chunks: [{ barrier: 'reader-held' }, { text: 'FORBIDDEN' }],
          expectedOutcome: 'cancelled',
        },
      ],
    },
  });
  try {
    const { model } = await synthesisRouter(fixture);
    const admission = new ExecutionAdmission({ desktop: 1, team: 1, provider: 1, queued: 8 });
    const stream = await (admittedLanguageModel(model as object, { team: 'root-reader-cancel', provider: 'custom-composite' }, admission) as any).doStream({
      prompt: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
    });
    await fixture.waitForEvent((event) => event.type === 'barrier');
    expect(admission.snapshot().queued).toBe(1);
    await stream.stream.getReader().cancel(new Error('reader-cancelled'));
    await fixture.waitForEvent((event) => event.type === 'cancelled');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(admission.snapshot().running).toBe(0);
    expect(admission.snapshot().pending).toBe(0);
    fixture.assertComplete();
  } finally {
    await fixture.close();
  }
});

test('SC37 real System1 closed decision and generative synthesis use concrete provider identities under global cap one', async () => {
  const admission = new ExecutionAdmission({ desktop: 1, team: 1, provider: 1, queued: 8 });
  const observed: Array<{ path: string; model: string; running: number; providers: Record<string, number> }> = [];
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    async fetch(request) {
      const body = (await request.json()) as any;
      const url = new URL(request.url);
      observed.push({ path: url.pathname, model: body.model ?? 'systemone', running: admission.snapshot().running, providers: admission.snapshot().providers });
      if (url.pathname === '/v1/systemone') return Response.json({ answers: { router: { type: 'choice', choice: 'synthesize' } } });
      if (url.pathname !== '/v1/chat/completions') return new Response('unexpected', { status: 404 });
      const text = body.model === 'candidate-a' ? 'CLOSED_A' : body.model === 'candidate-b' ? 'CLOSED_B' : 'CLOSED_SYNTHESIS';
      return Response.json({
        id: 'closed-fixture',
        object: 'chat.completion',
        created: 0,
        model: body.model,
        choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      });
    },
  });
  try {
    const { model, providerIds } = await synthesisRouter({ baseUrl: `${server.url.origin}/v1` }, true);
    const response = await generateText({
      model: admittedLanguageModel(model as object, { team: 'root-closed', provider: 'custom-composite' }, admission) as never,
      prompt: 'CLOSED_ROUTER_REQUEST',
      maxRetries: 0,
    });
    expect(response.text).toBe('CLOSED_SYNTHESIS');
    expect(observed).toHaveLength(4);
    expect(observed.every((row) => row.running === 1)).toBe(true);
    expect(observed.find((row) => row.path === '/v1/systemone')?.providers).toEqual({ [providerIds[1]]: 1 });
    expect(observed.find((row) => row.model === 'synthesis')?.providers).toEqual({ [providerIds[2]]: 1 });
    expect(admission.snapshot().running).toBe(0);
  } finally {
    server.stop(true);
  }
});
