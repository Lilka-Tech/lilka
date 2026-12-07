// Explicit real-network diagnostic. Does not execute tools or write application data.

import { channel } from 'node:diagnostics_channel';
import { readFileSync, writeFileSync } from 'node:fs';
import { Agent, fetch } from 'undici/index.js';

const key = readFileSync('src/infrastructure/deploy/env/.env', 'utf8')
  .match(/^\s*openrouter_api_key\s*=\s*(.*?)\s*$/im)?.[1]
  .trim()
  .replace(/^["']|["']$/g, '');
if (!key) throw new Error('Missing project key');
const events = [];
const sockets = new WeakMap();
let socketId = 0;
for (const name of ['undici:client:connected', 'undici:client:sendHeaders', 'undici:client:connectError', 'undici:request:error'])
  channel(name).subscribe((value) => {
    const socket = value.socket;
    if (socket && !sockets.has(socket)) sockets.set(socket, ++socketId);
    events.push({
      at: Date.now(),
      event: name,
      socketId: socket ? sockets.get(socket) : undefined,
      error: value.error ? { name: value.error.name, code: value.error.code, message: value.error.message.replaceAll(key, '[REDACTED]') } : undefined,
    });
  });
const results = [];
const dispatcher = process.env.PROBE_FRESH_CONNECTION === '1' ? new Agent({ pipelining: 0 }) : undefined;
async function request(index) {
  const start = Date.now();
  const marker = `TRANSPORT${index}OK`;
  try {
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'openai/gpt-4.1-mini', messages: [{ role: 'user', content: `Return exactly ${marker}` }], max_tokens: 32, stream: false }),
      signal: AbortSignal.timeout(180000),
      ...(dispatcher ? { dispatcher } : {}),
    });
    const body = await response.json();
    results.push({
      index,
      elapsedMs: Date.now() - start,
      status: response.status,
      id: body.id,
      text: body.choices?.[0]?.message?.content,
      error: body.error ? { code: body.error.code, message: String(body.error.message).replaceAll(key, '[REDACTED]') } : undefined,
      finishReason: body.choices?.[0]?.finish_reason,
    });
  } catch (e) {
    results.push({
      index,
      elapsedMs: Date.now() - start,
      error: {
        name: e.name,
        message: e.message.replaceAll(key, '[REDACTED]'),
        causeName: e.cause?.name,
        causeCode: e.cause?.code,
        causeMessage: e.cause?.message,
      },
    });
  }
  writeFileSync(
    process.env.PROBE_OUTPUT,
    JSON.stringify(
      {
        runtime: process.versions.bun ? `Bun ${process.versions.bun}` : `Node ${process.versions.node}`,
        transport: 'npm Undici',
        freshConnection: !!dispatcher,
        results,
        events,
      },
      null,
      2,
    ),
  );
}
for (let i = 0; i < 4; i++) await request(i);
await Promise.all([request(4), request(5)]);
await dispatcher?.close();
console.log(JSON.stringify(results));
