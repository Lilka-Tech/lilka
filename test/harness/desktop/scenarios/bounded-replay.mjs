import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { seedQualitySmoke } from '../fixtures/datasets/seed-api.ts';
import { startModelFixture } from '../fixtures/model-http/index.ts';
import { assertFileDatabaseOracle } from './quality-smoke.mjs';

async function until(operation, signal) {
  const end = Date.now() + 20000;
  let last;
  while (Date.now() < end) {
    signal.throwIfAborted();
    try {
      return await operation();
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw last ?? new Error('RECONNECT_ORACLE_DEADLINE');
}
/** Renderer is genuinely unloaded while the real provider/backend/journal continue. */
export async function verifyBoundedReplay(context, registerFixture) {
  const { page, client, environment, signal, mark = () => {} } = context;
  const prompt = 'HARNESS_BOUNDED_REPLAY_SOURCE_OFFSETS';
  const { a, b, c } = boundedReplayPayload();
  const fixture = await startModelFixture({ scenario: boundedReplayModelScenario() });
  registerFixture(fixture);
  const workspace = path.join(environment.paths.workspaces, 'bounded-replay');
  await mkdir(workspace, { recursive: true });
  const seeded = await seedQualitySmoke({ client, workspace, modelFixture: fixture });
  const conversationId = seeded.http.conversationId;
  const route = `#/projects/${seeded.projectId}/work?conversation=${conversationId}`;
  await page.evaluate((route) => {
    location.hash = route;
  }, route);
  const originalUrl = page.url();
  const composer = page.getByRole('textbox', { name: /^(Message|Mensagem)$/i });
  await composer.waitFor({ state: 'visible' });
  await composer.fill(prompt);
  await page.getByRole('button', { name: /^(Send|Enviar)$/i }).click();
  await fixture.waitForEvent((event) => event.type === 'barrier' && event.detail === 'after-a', { timeoutMs: 20000 });
  await page.getByText(a, { exact: true }).waitFor({ state: 'visible' });
  const { Database } = await import('bun:sqlite');
  const snapshot = () => {
    const db = new Database(environment.env.LILKA_DATABASE_PATH, { readonly: true });
    try {
      const rows = db
        .query(
          'SELECT b.id,b.digest,b.body,b.partIndexStart,b.partIndexEnd,b.modelCallId,t.generationRunId FROM response_part_batch_entity b JOIN execution_trace_entity t ON t.id=b.executionId WHERE t.conversationId=? ORDER BY b.createdAt,b.partIndexStart',
        )
        .all(conversationId);
      return {
        rows,
        text: rows
          .flatMap((row) => JSON.parse(row.body))
          .filter((part) => ['text', 'text-delta'].includes(part.type))
          .map((part) => part.payload.text ?? part.payload.textDelta ?? '')
          .join(''),
      };
    } finally {
      db.close();
    }
  };
  await until(() => {
    const value = snapshot();
    if (value.text !== a) throw new Error('First prefix not committed');
    return value;
  }, signal);
  // No React setters or subscription mocks: destroy the renderer document and its transports.
  await page.goto('about:blank');
  mark('reconnect-renderer-detached-after-a');
  fixture.releaseBarrier('after-a');
  await fixture.waitForEvent((event) => event.type === 'barrier' && event.detail === 'after-b');
  const committed = await until(() => {
    const value = snapshot();
    if (value.text !== a + b) throw new Error('Detached backend prefix not committed');
    return value;
  }, signal);
  const runId = committed.rows[0]?.generationRunId;
  if (!runId) throw new Error('Committed bounded replay prefix lacks real generationRunId');
  let cursor = {},
    replayed = '',
    replayPages = 0,
    replayBoundary;
  while (true) {
    signal.throwIfAborted();
    const replay = await client.messageRouter.queryConversationGenerationReplayPage.query({ conversationId, runId, ...cursor });
    replayPages++;
    replayBoundary = replay.liveFromEventIndex;
    for (const event of replay.events) {
      const part = event.payload;
      if (['text', 'text-delta'].includes(part.type)) replayed += part.text ?? part.textDelta ?? '';
    }
    if (!replay.events.length) break;
    const last = replay.events.at(-1);
    cursor = { executionId: last.executionId, afterSequence: last.sequence, afterPartIndex: last.partIndex };
    if (replayPages > committed.rows.length + 2) throw new Error('Bounded replay cursor did not make progress');
  }
  assertBoundedReplayText(replayed, a + b);
  if (!(replayBoundary > 0)) throw new Error('Fixture failed to evict real live ring');
  if (fixture.events.some((event) => event.type === 'cancelled')) throw new Error('Presentation detach cancelled provider work');
  let uiReplayResponses = 0,
    uiReplayedFirstPrefix = false;
  const replayReads = new Set();
  const observeReplay = (response) => {
    if (!response.url().includes('queryConversationGenerationReplayPage')) return;
    const read = response
      .json()
      .then((body) => {
        uiReplayResponses++;
        if (containsReplayPrefix(body, a)) uiReplayedFirstPrefix = true;
      })
      .finally(() => replayReads.delete(read));
    replayReads.add(read);
    // Response parse failures are observed through the explicit prefix deadline.
    void read.catch(() => {});
  };
  page.on('response', observeReplay);
  try {
    await page.goto(originalUrl, { waitUntil: 'domcontentloaded' });
    await page.getByRole('textbox', { name: /^(Message|Mensagem)$/i }).waitFor({ state: 'visible' });
    await page.getByText(/preview reached its display limit|prévia atingiu o limite de exibição/i).waitFor({ state: 'visible', timeout: 20000 });
    const liveDomBytes = await page.locator('body').evaluate((body) => new TextEncoder().encode(body.textContent ?? '').length);
    if (liveDomBytes >= Buffer.byteLength(b)) throw new Error('Bounded replay rendered full detached corpus');
    await until(() => {
      if (!uiReplayedFirstPrefix) throw new Error('Renderer did not fetch evicted first prefix from durable replay');
      return true;
    }, signal);
    mark('bounded-replay-active-prefix-reconciled-with-deferred-presentation');
    fixture.releaseBarrier('after-b');
    // Full output belongs to durable history/details; live UI deliberately defers it.
    const durable = await until(
      () => assertFileDatabaseOracle(environment.env.LILKA_DATABASE_PATH, [{ conversationId, turns: [{ prompt, expected: a + b + c }] }]),
      signal,
    );
    fixture.assertComplete();
    const final = snapshot();
    assertBoundedReplayText(final.text, a + b + c);
    for (const batch of committed.rows)
      if (!final.rows.some((row) => row.id === batch.id && row.digest === batch.digest)) throw new Error('Reconnect rewrote committed journal identity');
    return {
      status: 'passed',
      conversationId,
      expectedBytes: Buffer.byteLength(a + b + c),
      liveDomBytes,
      replayPages,
      uiReplayResponses,
      uiReplayedFirstPrefix,
      liveFromEventIndex: replayBoundary,
      providerDispatches: fixture.events.filter((event) => event.type === 'accepted').length,
      rendererDetached: true,
      backendStayedLive: true,
      confirmedPrefixOnce: true,
      durable,
      batchCount: final.rows.length,
      ringEvictionForcedByChargedBytes: true,
      livePrefixPresentation: 'explicitly-deferred-not-full-text-rendered',
    };
  } finally {
    page.off('response', observeReplay);
    await Promise.allSettled([...replayReads]);
  }
}

export function boundedReplayPayload() {
  const a = 'BOUNDED_REPLAY_CONFIRMED_A';
  const chunks = Array.from({ length: 24 }, (_, index) => ({
    text: `[BOUNDED_${String(index).padStart(2, '0')}]` + String.fromCharCode(65 + index).repeat(16384),
  }));
  return { a, b: chunks.map((chunk) => chunk.text).join(''), c: '_BOUNDED_REPLAY_FINAL', chunks };
}
export function assertBoundedReplayText(actual, expected) {
  if (actual !== expected) throw new Error('Bounded replay canonical text omitted, duplicated or reordered bytes');
  return true;
}

export function containsReplayPrefix(value, prefix, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 20) return false;
  if (value.payload && ['text', 'text-delta'].includes(value.payload.type) && value.payload.text === prefix) return true;
  return Object.values(value).some((child) => containsReplayPrefix(child, prefix, depth + 1));
}

export function boundedReplayModelScenario() {
  const { a, c, chunks } = boundedReplayPayload();
  return {
    id: 'packaged-bounded-replay',
    model: 'fixture-model',
    turns: [
      {
        id: 'bounded-replay',
        expect: { model: 'fixture-model', lastUserMessage: 'HARNESS_BOUNDED_REPLAY_SOURCE_OFFSETS', stream: true },
        chunks: [{ text: a }, { barrier: 'after-a' }, ...chunks, { barrier: 'after-b' }, { text: c }],
      },
    ],
  };
}
