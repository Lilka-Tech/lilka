import { expect, test } from 'bun:test';
import { assertBoundedReplayText, boundedReplayPayload } from './bounded-replay.mjs';

test('bounded replay deterministic corpus exceeds real ring while individual journal parts fit', () => {
  const { a, b, c, chunks } = boundedReplayPayload();
  expect(Buffer.byteLength(b)).toBeGreaterThan(256 * 1024);
  expect(chunks).toHaveLength(24);
  expect(chunks.every((chunk) => Buffer.byteLength(JSON.stringify(chunk)) < 32 * 1024)).toBe(true);
  expect(assertBoundedReplayText(a + b + c, a + b + c)).toBe(true);
  for (const bad of [
    b + c,
    a + b + b + c,
    a +
      [...chunks]
        .reverse()
        .map((chunk) => chunk.text)
        .join('') +
      c,
    a + b,
  ])
    expect(() => assertBoundedReplayText(bad, a + b + c)).toThrow();
});

test('renderer network proof requires actual durable event payload, not a marker elsewhere', async () => {
  const { containsReplayPrefix } = await import('./bounded-replay.mjs');
  expect(containsReplayPrefix({ result: { data: { events: [{ payload: { type: 'text', text: 'A' } }] } } }, 'A')).toBe(true);
  expect(containsReplayPrefix({ error: 'A', events: [] }, 'A')).toBe(false);
  expect(containsReplayPrefix({ events: [{ payload: { type: 'text', text: 'AA' } }] }, 'A')).toBe(false);
});

test('real loopback fixture holds prefix/corpus/final boundaries and admits exactly one strict request', async () => {
  const { startModelFixture } = await import('../fixtures/model-http/index.ts');
  const { boundedReplayModelScenario } = await import('./bounded-replay.mjs');
  const fixture = await startModelFixture({ scenario: boundedReplayModelScenario() });
  try {
    const response = await fetch(`${fixture.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'fixture-model', stream: true, messages: [{ role: 'user', content: 'HARNESS_BOUNDED_REPLAY_SOURCE_OFFSETS' }] }),
    });
    const body = response.text();
    await fixture.waitForEvent((event) => event.type === 'barrier' && event.detail === 'after-a');
    fixture.releaseBarrier('after-a');
    await fixture.waitForEvent((event) => event.type === 'barrier' && event.detail === 'after-b');
    fixture.releaseBarrier('after-b');
    const stream = await body;
    const text = stream
      .split('\n')
      .filter((line) => line.startsWith('data: {'))
      .map((line) => JSON.parse(line.slice(6)))
      .map((packet) => packet.choices?.[0]?.delta?.content ?? '')
      .join('');
    const { a, b, c } = boundedReplayPayload();
    expect(assertBoundedReplayText(text, a + b + c)).toBe(true);
    expect(fixture.events.filter((event) => event.type === 'accepted')).toHaveLength(1);
    fixture.assertComplete();
  } finally {
    await fixture.close();
  }
});
