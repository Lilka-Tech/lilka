import { expect, test } from 'bun:test';
import { admittedLanguageModel, ExecutionAdmission } from '@/server/lilka/messages/domain/services/execution-admission';

for (const count of [1, 4, 16, 40])
  test(`SC13 admission bounds ${count} requests across two teams`, async () => {
    const admission = new ExecutionAdmission({ desktop: 3, team: 2, provider: 2, queued: 100 });
    let active = 0,
      max = 0;
    await Promise.all(
      Array.from({ length: count }, async (_, index) => {
        const lease = await admission.acquire({ team: `t${index % 2}`, provider: `p${index % 3}` });
        active++;
        max = Math.max(max, active);
        const snap = admission.snapshot();
        expect(snap.running).toBeLessThanOrEqual(3);
        expect(Object.values(snap.teams).every((n) => n <= 2)).toBe(true);
        expect(Object.values(snap.providers).every((n) => n <= 2)).toBe(true);
        await new Promise((r) => setTimeout(r, 1));
        active--;
        lease.release();
        lease.release();
      }),
    );
    expect(max).toBeLessThanOrEqual(3);
    expect(admission.snapshot().running).toBe(0);
  });
test('SC15 SC36 cancel before grant and immediately after grant fences provider dispatch', async () => {
  const admission = new ExecutionAdmission({ desktop: 1, team: 1, provider: 1, queued: 1 });
  const held = await admission.acquire({ team: 't', provider: 'p' });
  const abort = new AbortController();
  const waiting = admission.acquire({ team: 't', provider: 'p', signal: abort.signal });
  await expect(admission.acquire({ team: 't', provider: 'p' })).rejects.toThrow('ADMISSION_QUEUE_FULL');
  abort.abort();
  await expect(waiting).rejects.toThrow('ADMISSION_CANCELLED');
  held.release();
  const controller = new AbortController();
  let dispatches = 0;
  const model = admittedLanguageModel(
    {
      async doGenerate() {
        dispatches++;
        return 'ok';
      },
    },
    { team: 't', provider: 'p', signal: controller.signal },
    admission,
  );
  const result = model.doGenerate();
  controller.abort();
  await expect(result).rejects.toThrow('ADMISSION_CANCELLED');
  expect(dispatches).toBe(0);
  expect(admission.snapshot().running).toBe(0);
});
test('SC14 SC22 minimum capacity releases parent inference before child and ask_parent inference', async () => {
  const admission = new ExecutionAdmission({ desktop: 1, team: 1, provider: 1, queued: 10 });
  const model = admittedLanguageModel(
    {
      async doStream() {
        return {
          stream: new ReadableStream({
            start(c) {
              c.enqueue('provider');
              c.close();
            },
          }),
        };
      },
    },
    { team: 'root', provider: 'p' },
    admission,
  );
  const infer = async () => {
    const result = await model.doStream();
    const reader = result.stream.getReader();
    while (!(await reader.read()).done) {}
  };
  await infer();
  await infer();
  await infer();
  await infer();
  expect(admission.snapshot().running).toBe(0);
});

test('SC14 real HTTP SDK nested parent child ask_parent completes at minimum provider capacity', async () => {
  const { streamText, tool, jsonSchema, stepCountIs } = await import('ai');
  const { CustomOpenAiCompatibleProviderFactory } = await import('@/server/shared/modules/ai/custom-openai.port');
  const { startModelFixture } = await import('../../fixtures/model-http');
  const call = (id: string, name: string) => ({ toolCall: { index: 0, id, name, arguments: '{}' } });
  const fixture = await startModelFixture({
    scenario: {
      id: 'minimum-admission-nested',
      turns: [
        { id: 'root-spawn', expect: { model: 'fixture-model', lastUserMessage: 'root' }, chunks: [call('spawn', 'spawn')], finishReason: 'tool_calls' },
        { id: 'child-asks', expect: { model: 'fixture-model', lastUserMessage: 'child' }, chunks: [call('ask', 'ask_parent')], finishReason: 'tool_calls' },
        { id: 'parent-answers', expect: { model: 'fixture-model', lastUserMessage: 'question' }, chunks: [{ text: 'NEEDED_ANSWER' }] },
        {
          id: 'child-completes',
          expect: {
            model: 'fixture-model',
            lastUserMessage: 'child',
            validate(body) {
              if (!JSON.stringify(body.messages.filter((m) => m.role === 'tool')).includes('NEEDED_ANSWER')) throw Error('MISSING_PARENT_ANSWER');
            },
          },
          chunks: [{ text: 'CHILD_RESULT' }],
        },
        {
          id: 'root-completes',
          expect: {
            model: 'fixture-model',
            lastUserMessage: 'root',
            validate(body) {
              if (!JSON.stringify(body.messages.filter((m) => m.role === 'tool')).includes('CHILD_RESULT')) throw Error('MISSING_CHILD_RESULT');
            },
          },
          chunks: [{ text: 'ROOT_RESULT' }],
        },
      ],
    },
  });
  try {
    const base = await new CustomOpenAiCompatibleProviderFactory().create({
      modelName: 'fixture-model',
      providerName: 'desktop-fixture',
      baseUrl: fixture.baseUrl,
      apiKey: 'fixture-only',
      authFields: [],
    });
    const admission = new ExecutionAdmission({ desktop: 1, team: 1, provider: 1, queued: 8 });
    const model = admittedLanguageModel(base as object, { team: 'root', provider: 'fixture' }, admission) as typeof base;
    const infer = async (prompt: string, tools: any = {}) => {
      const result = streamText({ model, prompt, tools, stopWhen: stepCountIs(4) });
      return await result.text;
    };
    const tools = {
      spawn: tool({
        inputSchema: jsonSchema({ type: 'object', properties: {} }),
        execute: async () =>
          infer('child', { ask_parent: tool({ inputSchema: jsonSchema({ type: 'object', properties: {} }), execute: async () => infer('question') }) }),
      }),
    };
    expect(await infer('root', tools)).toBe('ROOT_RESULT');
    fixture.assertComplete();
    expect(admission.snapshot()).toMatchObject({ running: 0, queued: 0 });
  } finally {
    await fixture.close();
  }
});

test('SC36 opaque prompt phases preserve tool ownership and admit nested work at capacity one', async () => {
  const { InferencePhaseAdmission } = await import('@/server/lilka/messages/domain/services/execution-admission');
  const admission = new ExecutionAdmission({ desktop: 1, team: 1, provider: 1, queued: 4 });
  const parent = new InferencePhaseAdmission({ team: 't', provider: 'p' }, admission);
  await parent.enter();
  expect(admission.snapshot().running).toBe(1);
  parent.toolStarted('join');
  expect(admission.snapshot().running).toBe(0);
  const child = await admission.acquire({ team: 't', provider: 'p' });
  expect(admission.snapshot().running).toBe(1);
  child.release();
  await Promise.all([parent.toolFinished('join'), parent.enter()]);
  expect(admission.snapshot().running).toBe(1);
  parent.close();
  expect(admission.snapshot().running).toBe(0);
  const held = await admission.acquire({ team: 't', provider: 'p' });
  const blocked = new InferencePhaseAdmission({ team: 't', provider: 'p' }, admission);
  const pending = blocked.enter();
  blocked.close();
  await expect(pending).rejects.toThrow('ADMISSION_CANCELLED');
  held.release();
  expect(admission.snapshot().queued).toBe(0);
});
test('SC15 dispatch cancellation wins while durable beforeDispatch is in flight', async () => {
  const admission = new ExecutionAdmission({ desktop: 1, team: 1, provider: 1, queued: 2 });
  const abort = new AbortController();
  let dispatches = 0;
  const model = admittedLanguageModel(
    {
      async doGenerate() {
        dispatches++;
        return 'ok';
      },
    },
    {
      team: 't',
      provider: 'p',
      signal: abort.signal,
      beforeDispatch: async () => {
        abort.abort();
      },
    },
    admission,
  );
  await expect(model.doGenerate()).rejects.toThrow('ADMISSION_CANCELLED');
  expect(dispatches).toBe(0);
  expect(admission.snapshot().running).toBe(0);
});

test('SC15 abort without stream consumer holds lease until provider cancellation acknowledges', async () => {
  const admission = new ExecutionAdmission({ desktop: 1, team: 1, provider: 1, queued: 2 });
  const abort = new AbortController();
  let cancelled = false;
  let acknowledge!: () => void;
  const barrier = new Promise<void>((resolve) => {
    acknowledge = resolve;
  });
  const model = admittedLanguageModel(
    {
      async doStream() {
        return {
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue('buffered');
            },
            async cancel() {
              cancelled = true;
              await barrier;
            },
          }),
        };
      },
    },
    { team: 't', provider: 'p', signal: abort.signal },
    admission,
  );
  const result = await model.doStream();
  await Promise.resolve();
  abort.abort();
  await Promise.resolve();
  expect(cancelled).toBe(true);
  expect(admission.snapshot().running).toBe(1);
  acknowledge();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(admission.snapshot().running).toBe(0);
  await result.stream.cancel();
});

test('SC37 oldest eligible provider work progresses without blocked-provider head-of-line deadlock', async () => {
  const admission = new ExecutionAdmission({ desktop: 2, team: 2, provider: 1, queued: 4 });
  const held = await admission.acquire({ team: 'a', provider: 'blocked' });
  const order: string[] = [];
  const first = admission.acquire({ team: 'a', provider: 'blocked' }).then(async (lease) => {
    order.push('first');
    await lease.release();
  });
  const second = admission.acquire({ team: 'a', provider: 'blocked' }).then(async (lease) => {
    order.push('second');
    await lease.release();
  });
  const independent = await admission.acquire({ team: 'b', provider: 'available' });
  order.push('independent');
  await independent.release();
  expect(order).toEqual(['independent']);
  await held.release();
  await Promise.all([first, second]);
  expect(order).toEqual(['independent', 'first', 'second']);
});
test('SC15 actual HTTP SDK cancellation releases provider ownership and never dispatches continuation', async () => {
  const { streamText } = await import('ai');
  const { CustomOpenAiCompatibleProviderFactory } = await import('@/server/shared/modules/ai/custom-openai.port');
  const { startModelFixture } = await import('../../fixtures/model-http');
  const fixture = await startModelFixture({
    scenario: {
      id: 'admitted-real-cancel',
      turns: [{ id: 'blocked', expect: { model: 'fixture-model', lastUserMessage: 'blocked' }, chunks: [{ barrier: 'hold' }], expectedOutcome: 'cancelled' }],
    },
  });
  try {
    const base = await new CustomOpenAiCompatibleProviderFactory().create({
      modelName: 'fixture-model',
      providerName: 'fixture',
      baseUrl: fixture.baseUrl,
      apiKey: 'fixture-only',
      authFields: [],
    });
    const admission = new ExecutionAdmission({ desktop: 1, team: 1, provider: 1, queued: 2 });
    const abort = new AbortController();
    const model = admittedLanguageModel(base as object, { team: 't', provider: 'p', signal: abort.signal }, admission) as typeof base;
    const response = streamText({ model, prompt: 'blocked', abortSignal: abort.signal });
    const reading = response.text.then(
      (text) => ({ text }),
      (error) => ({ error }),
    );
    await fixture.waitForEvent((event) => event.type === 'barrier');
    abort.abort();
    await reading;
    await fixture.waitForEvent((event) => event.type === 'cancelled');
    expect(admission.snapshot().running).toBe(0);
    expect(fixture.events.filter((event) => event.type === 'accepted').length).toBe(1);
    fixture.assertComplete();
  } finally {
    await fixture.close();
  }
});
