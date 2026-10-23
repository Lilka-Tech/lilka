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
export async function verifyReconnect(context, registerFixture) {
  const { page, client, environment, signal, mark = () => {} } = context;
  const prompt = 'HARNESS_RECONNECT_SOURCE_OFFSETS';
  const a = 'RECONNECT_CONFIRMED_A',
    b = '_B',
    c = '_C';
  const fixture = await startModelFixture({
    scenario: {
      id: 'packaged-reconnect',
      model: 'fixture-model',
      turns: [
        {
          id: 'reconnect',
          expect: { model: 'fixture-model', lastUserMessage: prompt, stream: true },
          chunks: [{ text: a }, { barrier: 'after-a' }, { text: b }, { barrier: 'after-b' }, { text: c }],
        },
      ],
    },
  });
  registerFixture(fixture);
  const workspace = path.join(environment.paths.workspaces, 'reconnect');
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
  if (fixture.events.some((event) => event.type === 'cancelled')) throw new Error('Presentation detach cancelled provider work');
  await page.goto(originalUrl, { waitUntil: 'domcontentloaded' });
  await until(async () => {
    const matches = page.getByText(a + b, { exact: true });
    if ((await matches.count()) !== 1) throw new Error('Replay duplicated or omitted confirmed prefix');
    await matches.waitFor({ state: 'visible', timeout: 1000 });
    return true;
  }, signal);
  mark('reconnect-confirmed-ab-applied-once');
  fixture.releaseBarrier('after-b');
  await page.getByText(a + b + c, { exact: true }).waitFor({ state: 'visible', timeout: 20000 });
  const durable = await until(
    () => assertFileDatabaseOracle(environment.env.LILKA_DATABASE_PATH, [{ conversationId, turns: [{ prompt, expected: a + b + c }] }]),
    signal,
  );
  fixture.assertComplete();
  const final = snapshot();
  if (final.text !== a + b + c) throw new Error('Reconnect canonical journal differs from expected');
  for (const batch of committed.rows)
    if (!final.rows.some((row) => row.id === batch.id && row.digest === batch.digest))
      throw new Error('Reconnect rewrote committed journal identity');
  return {
    status: 'passed',
    conversationId,
    expected: a + b + c,
    providerDispatches: fixture.events.filter((event) => event.type === 'accepted').length,
    rendererDetached: true,
    backendStayedLive: true,
    confirmedPrefixOnce: true,
    durable,
    batchCount: final.rows.length,
    intralotBoundaryVariant: 'covered-by-separate-cursor-contracts',
  };
}
