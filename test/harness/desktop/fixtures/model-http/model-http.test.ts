import { afterEach, describe, expect, it } from 'bun:test';
import { generateText, jsonSchema, stepCountIs, streamText, tool } from 'ai';
import { CustomOpenAiCompatibleProviderFactory } from '../../../../../src/server/shared/modules/ai/custom-openai.port';
import { type ModelScenario, startModelFixture } from './index';

const open: Array<Awaited<ReturnType<typeof startModelFixture>>> = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((fixture) => fixture.close()));
});
async function fixture(scenario: ModelScenario) {
  const value = await startModelFixture({ scenario });
  open.push(value);
  return value;
}
async function model(baseUrl: string) {
  return new CustomOpenAiCompatibleProviderFactory().create({
    modelName: 'fixture-model',
    providerName: 'desktop-fixture',
    baseUrl,
    apiKey: 'fixture-only',
    authFields: [],
  });
}
const expected = (lastUserMessage = 'hello') => ({ model: 'fixture-model', lastUserMessage });

describe('desktop OpenAI-compatible HTTP protocol fixture', () => {
  it('serves models and streams Unicode through the actual custom provider factory', async () => {
    const server = await fixture({ id: 'text', turns: [{ id: 'first', expect: { ...expected(), stream: true }, chunks: [{ text: 'Olá ' }, { text: '🌎' }] }] });
    const models: any = await (await fetch(`${server.baseUrl}/models`)).json();
    expect(models.data[0].id).toBe('fixture-model');
    const output = streamText({ model: await model(server.baseUrl), prompt: 'hello', maxRetries: 0 });
    expect(await output.text).toBe('Olá 🌎');
    expect((await output.usage).totalTokens).toBe(2);
    server.assertComplete();
  });

  it('executes fragmented tool arguments and validates the second request through SDK tools', async () => {
    let effects = 0;
    const server = await fixture({
      id: 'tool',
      turns: [
        {
          id: 'call',
          expect: { ...expected(), toolNames: ['echo'] },
          chunks: [{ toolCall: { index: 0, id: 'call-echo', name: 'echo', arguments: '{"value":' } }, { toolCall: { index: 0, arguments: '"fixture"}' } }],
        },
        {
          id: 'answer',
          expect: {
            ...expected(),
            validate(body) {
              const result = body.messages.find((message) => message.role === 'tool');
              expect(result?.tool_call_id).toBe('call-echo');
              expect(JSON.parse(String(result?.content))).toEqual({ echoed: 'fixture' });
            },
          },
          chunks: [{ text: 'effect confirmed' }],
        },
      ],
    });
    const output = streamText({
      model: await model(server.baseUrl),
      prompt: 'hello',
      maxRetries: 0,
      stopWhen: stepCountIs(2),
      tools: {
        echo: tool({
          inputSchema: jsonSchema<{ value: string }>({
            type: 'object',
            properties: { value: { type: 'string' } },
            required: ['value'],
            additionalProperties: false,
          }),
          execute: async ({ value }) => {
            effects++;
            return { echoed: value };
          },
        }),
      },
    });
    expect(await output.text).toBe('effect confirmed');
    expect(effects).toBe(1);
    server.assertComplete();
  });

  it('supports non-streaming completions and two deliberate user turns', async () => {
    const server = await fixture({
      id: 'two',
      turns: [
        { id: 'one', expect: { ...expected('first'), stream: false }, chunks: [{ text: 'one' }] },
        { id: 'two', expect: { ...expected('second'), stream: false }, chunks: [{ text: 'two' }] },
      ],
    });
    const engine = await model(server.baseUrl);
    expect((await generateText({ model: engine, prompt: 'first', maxRetries: 0 })).text).toBe('one');
    expect(
      (
        await generateText({
          model: engine,
          messages: [
            { role: 'user', content: 'first' },
            { role: 'assistant', content: 'one' },
            { role: 'user', content: 'second' },
          ],
          maxRetries: 0,
        })
      ).text,
    ).toBe('two');
    server.assertComplete();
  });

  it('returns scripted provider errors without silently treating them as completed output', async () => {
    const server = await fixture({
      id: 'error',
      turns: [{ id: 'reject', expect: expected(), error: { status: 429, message: 'scripted rate limit', retryAfter: '0' } }],
    });
    await expect(generateText({ model: await model(server.baseUrl), prompt: 'hello', maxRetries: 0 })).rejects.toThrow('scripted rate limit');
    expect(server.events.some((event) => event.type === 'error-response')).toBe(true);
    server.assertComplete();
  });

  it('waits on a named barrier and resumes only when released', async () => {
    const server = await fixture({
      id: 'barrier',
      turns: [{ id: 'wait', expect: expected(), chunks: [{ text: 'before' }, { barrier: 'continue' }, { text: 'after' }] }],
    });
    const result = streamText({ model: await model(server.baseUrl), prompt: 'hello', maxRetries: 0 });
    const text = result.text;
    await server.waitForEvent((event) => event.type === 'barrier');
    expect(server.events.some((event) => event.type === 'completed')).toBe(false);
    server.releaseBarrier('continue');
    expect(await text).toBe('beforeafter');
    server.assertComplete();
  });

  it('observes real client cancellation while the server is waiting', async () => {
    const server = await fixture({ id: 'cancel', turns: [{ id: 'wait', expectedOutcome: 'cancelled', expect: expected(), chunks: [{ barrier: 'never' }] }] });
    const controller = new AbortController();
    const response = await fetch(`${server.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'fixture-model', messages: [{ role: 'user', content: 'hello' }], stream: true }),
      signal: controller.signal,
    });
    const body = response.text().catch(() => 'aborted');
    await server.waitForEvent((event) => event.type === 'barrier');
    controller.abort();
    await body;
    await server.waitForEvent((event) => event.type === 'cancelled');
    server.assertComplete();
  });

  it('fails unexpected requests and refuses to claim scenario completion', async () => {
    const server = await fixture({ id: 'strict', turns: [{ id: 'only', expect: expected(), chunks: [{ text: 'ok' }] }] });
    expect(
      (
        await fetch(`${server.baseUrl}/chat/completions`, {
          method: 'POST',
          body: JSON.stringify({ model: 'fixture-model', messages: [{ role: 'user', content: 'WRONG' }] }),
        })
      ).status,
    ).toBe(409);
    expect(() => server.assertComplete()).toThrow('FIXTURE_UNEXPECTED_REQUESTS');
  });

  it('closes blocked streams and releases its port idempotently', async () => {
    const server = await fixture({ id: 'close', turns: [{ id: 'wait', expect: expected(), chunks: [{ barrier: 'never' }] }] });
    const response = await fetch(`${server.baseUrl}/chat/completions`, {
      method: 'POST',
      body: JSON.stringify({ model: 'fixture-model', messages: [{ role: 'user', content: 'hello' }], stream: true }),
    });
    const body = response.text().catch(() => 'closed');
    await server.waitForEvent((event) => event.type === 'barrier');
    await server.close();
    await body;
    await server.close();
    await expect(fetch(`${server.baseUrl}/models`)).rejects.toThrow();
  });
});
