// Real OpenRouter SDK diagnostic: synthetic text only, no tools, no retries.
import { readFileSync, writeFileSync } from 'node:fs';
import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import { generateText, streamText } from 'ai';
import { fetch } from 'undici/index.js';

const key = readFileSync('src/infrastructure/deploy/env/.env', 'utf8')
  .match(/^\s*openrouter_api_key\s*=\s*(.*?)\s*$/im)?.[1]
  .trim()
  .replace(/^["']|["']$/g, '');
const transport = process.env.PROBE_PROVIDER_FETCH === '1' ? (await import('../../src/server/shared/modules/ai/provider-fetch.ts')).providerFetch : fetch;
const observations = [];
let seq = 0;
const traced = async (input, init) => {
  const n = seq++,
    start = Date.now();
  const payload = JSON.parse(init.body);
  const obs = {
    n,
    requestFields: Object.keys(payload),
    stream: payload.stream,
    max_tokens: payload.max_tokens,
    messageCount: payload.messages?.length,
    requestBytes: init.body.length,
  };
  observations.push(obs);
  try {
    const r = await transport(input, init);
    obs.headersMs = Date.now() - start;
    obs.status = r.status;
    const reader = r.body.getReader();
    const body = new ReadableStream({
      async pull(c) {
        try {
          const v = await reader.read();
          if (obs.firstByteMs === undefined && !v.done) obs.firstByteMs = Date.now() - start;
          if (v.done) {
            obs.totalMs = Date.now() - start;
            c.close();
          } else c.enqueue(v.value);
        } catch (e) {
          obs.readError = { name: e.name, message: e.message, code: e.code, causeCode: e.cause?.code };
          c.error(e);
        }
      },
      cancel(r) {
        return reader.cancel(r);
      },
    });
    return new Response(body, { status: r.status, headers: r.headers });
  } catch (e) {
    obs.fetchError = { name: e.name, message: e.message, code: e.code, causeCode: e.cause?.code };
    throw e;
  }
};
const model = createOpenRouter({ apiKey: key, fetch: traced })('openai/gpt-4.1-mini');
const results = [];
async function run(index, stream) {
  const marker = `SDKTRANSPORT${index}OK`,
    start = Date.now();
  const args = {
    model,
    maxOutputTokens: 2048,
    maxRetries: 0,
    abortSignal: AbortSignal.timeout(180000),
    system:
      'Follow the latest user request exactly. Use authorized coordination tools when provided. When a marker is requested without coordination, return exactly that marker and no extra words.',
    messages: [
      { role: 'user', content: 'Return exactly SDKINITIALOK' },
      { role: 'assistant', content: 'SDKINITIALOK' },
      { role: 'user', content: `Return exactly ${marker}` },
    ],
  };
  try {
    const result = stream ? streamText(args) : await generateText(args);
    results.push({ index, stream, text: await result.text, elapsedMs: Date.now() - start, finishReason: await result.finishReason });
  } catch (e) {
    results.push({
      index,
      stream,
      elapsedMs: Date.now() - start,
      error: { name: e.name, message: e.message.replaceAll(key, '[REDACTED]'), causeCode: e.cause?.code },
    });
  }
  writeFileSync(process.env.PROBE_OUTPUT, JSON.stringify({ runtime: process.versions.bun ? 'Bun' : 'Node', results, observations }, null, 2));
}
if (process.env.PROBE_MINIMAL === '1') {
  await run(0, false);
  await run(1, true);
} else {
  for (let i = 0; i < 4; i++) await run(i, false);
  await Promise.all([run(4, false), run(5, false)]);
  await Promise.all([run(6, true), run(7, true)]);
}
console.log(JSON.stringify(results));
