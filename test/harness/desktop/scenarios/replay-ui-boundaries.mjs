import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { seedQualitySmoke } from '../fixtures/datasets/seed-api.ts';
import { startModelFixture } from '../fixtures/model-http/index.ts';
import { assertImmutablePrefix, committedText, readConversation, submitThroughUi, until } from './local-campaign-utils.mjs';
import { messageText } from './quality-smoke.mjs';
import { assertRendererReplayProgress, installReplayUiTransport, observeRendererReplayPages } from './replay-ui-transport.mjs';
export const SC20_A = 'SC20_REASON_A',
  SC20_B = 'SC20_REASON_B';
const FILL = Array.from({ length: 1400 }, (_, i) => `[s${i}]`);
export const SC20_REASON = SC20_A + SC20_B + FILL.join('');
export function forcedReplayScenario() {
  return {
    id: 'sc20-forced-renderer',
    turns: [
      {
        id: 'A',
        expect: { model: 'fixture-model', stream: true, lastUserMessage: 'SC20_PROMPT_A' },
        chunks: [
          { text: 'SC20_TEXT_A' },
          { reasoning: SC20_A },
          { reasoning: SC20_B },
          ...FILL.map((reasoning) => ({ reasoning })),
          { barrier: 'A-confirmed-held' },
          { text: 'SC20_FINAL_A' },
        ],
      },
      {
        id: 'B',
        expect: { model: 'fixture-model', stream: true, lastUserMessage: 'SC20_PROMPT_B' },
        chunks: [{ text: 'SC20_TEXT_B' }, { barrier: 'B-active-held' }, { text: 'SC20_FINAL_B' }],
      },
    ],
  };
}
export function assertCoalescedCapturedPrefix(snapshot, captured) {
  if (committedText(snapshot) !== 'SC20_TEXT_A') throw Error('SC20_DURABLE_PREFIX_NOT_EXACT');
  let found;
  for (const row of snapshot.batches)
    for (const part of JSON.parse(row.body)) {
      const p = part.payload,
        source = p?.journalSource,
        text = p?.text ?? p?.textDelta ?? p?.delta ?? '';
      if (
        source?.streamKey === row.modelCallId &&
        source.streamKey === captured.source.streamKey &&
        source.sourceStart <= captured.source.sourceStart &&
        source.sourceEnd > captured.source.sourceEnd &&
        text.startsWith(SC20_A + SC20_B)
      )
        found = { batchId: row.id, digest: row.digest, partIndex: part.partIndex, source, sequence: part.sequence };
    }
  if (!found) throw Error('SC20_DURABLE_COALESCED_AB_NOT_PROVEN');
  return found;
}
async function assertVisibleResponse(page, marker, expected) {
  const article = page.locator('article.lk-agent-response').filter({ hasText: marker });
  if ((await article.count()) !== 1 || !(await article.isVisible())) throw Error('SC20_UI_RESPONSE_NOT_UNIQUE');
  const text = await article.evaluate((root) => {
    const walker = root.ownerDocument.createTreeWalker(root, 4);
    let node,
      body = '',
      reason = '';
    while ((node = walker.nextNode())) {
      const value = node.textContent ?? '';
      if (node.parentElement?.closest('[data-reasoning-part]')) reason += value;
      else if (value.includes('SC20_')) body += value;
    }
    return { body, reason };
  });
  if (text.body !== expected) throw Error('SC20_UI_NARRATIVE_NOT_EXACT');
  return { text, article };
}
export async function verifyReplayUiBoundaries(context, registerFixture, options = {}) {
  const { page, client, environment, signal } = context;
  const fixture = await startModelFixture({ scenario: forcedReplayScenario() });
  registerFixture(fixture);
  const workspace = path.join(environment.paths.workspaces, 'sc20-forced-ui');
  await mkdir(workspace, { recursive: true });
  const seed = await seedQualitySmoke({ client, workspace, modelFixture: fixture }),
    conversationId = seed.http.conversationId;
  const proxy = await installReplayUiTransport(page, { prefix: SC20_A });
  const report = {
    status: 'running',
    scenario: 'SC20-forced-renderer-partial-source-wholebatch-replay-and-retired-ABA',
    uiPartialBatchCursor: false,
    privateReactOrReducerMutation: false,
    transport: 'actual Playwright websocket pass-through with bounded withholding and literal disconnect',
    abaScope: 'original captured retired run/subscription envelope; IDs are not remapped',
    cases: [],
    rendererJournalRequests: 0,
  };
  const replayHttp = observeRendererReplayPages(page);
  let scenarioFailure;
  const save = () =>
    writeFile(
      path.join(environment.paths.artifacts, 'replay-ui-forced.json'),
      JSON.stringify({ ...report, wire: proxy.state, rendererReplay: replayHttp.state }, null, 2),
    );
  try {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await submitThroughUi(page, seed.projectId, conversationId, 'SC20_PROMPT_A');
    await fixture.waitForEvent((e) => e.type === 'barrier' && e.detail === 'A-confirmed-held');
    const prefix = await until(async () => {
      proxy.check();
      if (!proxy.state.captured) throw Error('SC20_PREFIX_FRAME_NOT_CAPTURED');
      const article = page.locator('article.lk-agent-response').filter({ hasText: 'SC20_TEXT_A' });
      if ((await article.count()) !== 1 || !(await article.isVisible()) || !(await article.innerText()).includes(SC20_A))
        throw Error('SC20_PARTIAL_PREFIX_NOT_RENDERED');
      const before = await readConversation(environment.env.LILKA_DATABASE_PATH, conversationId);
      return { snapshot: before, coalesced: assertCoalescedCapturedPrefix(before, proxy.state.captured) };
    }, signal);
    if (prefix.snapshot.runs[0].id !== proxy.state.captured.runId) throw Error('SC20_RUN_OWNER_MISMATCH');
    proxy.disconnect();
    await until(
      async () => {
        proxy.check();
        replayHttp.check();
        if (
          proxy.state.gaps < 1 ||
          !proxy.state.subscriptions.some((x) => x.runId === prefix.snapshot.runs[0].id && x.connection > proxy.state.captured.connection)
        )
          throw Error('SC20_RENDERER_RECONNECT_GAP_NOT_OBSERVED');
        report.rendererCursorProof = assertRendererReplayProgress(replayHttp.state.pages, {
          runId: prefix.snapshot.runs[0].id,
          conversationId,
          captured: proxy.state.captured,
        });
        report.rendererJournalRequests = replayHttp.state.requests;
        const article = page.locator('article.lk-agent-response').filter({ hasText: 'SC20_TEXT_A' });
        const reason = await article.locator('[data-reasoning-part]').innerText();
        if (reason !== SC20_REASON) throw Error('SC20_REPLAY_SUFFIX_NOT_RENDERED');
        return true;
      },
      signal,
      30000,
    );
    fixture.releaseBarrier('A-confirmed-held');
    const first = await until(async () => {
      const value = await readConversation(environment.env.LILKA_DATABASE_PATH, conversationId);
      if (value.runs[0]?.status !== 'completed' || committedText(value) !== 'SC20_TEXT_ASC20_FINAL_A') throw Error('SC20_A_CANONICAL_PENDING');
      assertImmutablePrefix(prefix.snapshot, value);
      await assertVisibleResponse(page, 'SC20_TEXT_A', 'SC20_TEXT_ASC20_FINAL_A');
      return value;
    }, signal);
    report.uiPartialProvisionalSource = true;
    report.uiPartialBatchCursor = false;
    report.uiPageContract = 'whole-batch journal pages; intrabatch API separately covered';
    report.cases.push({
      kind: 'actual-partial-source-gap-wholebatch-replay',
      runId: first.runs[0].id,
      coalesced: prefix.coalesced,
      confirmedPrefixImmutable: true,
      gapObserved: true,
    });
    await save();
    await submitThroughUi(page, seed.projectId, conversationId, 'SC20_PROMPT_B');
    await fixture.waitForEvent((e) => e.type === 'barrier' && e.detail === 'B-active-held');
    await until(async () => {
      await assertVisibleResponse(page, 'SC20_TEXT_B', 'SC20_TEXT_B');
      proxy.check();
      if (!proxy.state.retired.some((x) => x.runId === first.runs[0].id)) throw Error('SC20_A_NOT_WIRE_RETIRED');
      return true;
    }, signal);
    proxy.replayStale();
    await page.evaluate(() => {
      location.hash = '#/projects';
    });
    await page.getByRole('textbox', { name: /^(Message|Mensagem)$/i }).waitFor({ state: 'hidden' });
    await page.evaluate((route) => {
      location.hash = route;
    }, `#/projects/${seed.projectId}/work?conversation=${conversationId}`);
    await until(() => assertVisibleResponse(page, 'SC20_TEXT_B', 'SC20_TEXT_B'), signal);
    proxy.replayStale();
    const stableUntil = Date.now() + 500;
    while (Date.now() < stableUntil) {
      signal?.throwIfAborted();
      await assertVisibleResponse(page, 'SC20_TEXT_B', 'SC20_TEXT_B');
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    fixture.releaseBarrier('B-active-held');
    const final = await until(async () => {
      proxy.check();
      const value = await readConversation(environment.env.LILKA_DATABASE_PATH, conversationId);
      const assistants = value.messages.filter((x) => x.role === 'assistant'),
        users = value.messages.filter((x) => x.role === 'user');
      if (
        committedText(value) !== 'SC20_TEXT_ASC20_FINAL_ASC20_TEXT_BSC20_FINAL_B' ||
        users.length !== 2 ||
        messageText(users[0]) !== 'SC20_PROMPT_A' ||
        messageText(users[1]) !== 'SC20_PROMPT_B' ||
        value.runs.length !== 2 ||
        value.runs.some((x) => x.status !== 'completed') ||
        assistants.length !== 2 ||
        messageText(assistants[0]) !== 'SC20_TEXT_ASC20_FINAL_A' ||
        messageText(assistants[1]) !== 'SC20_TEXT_BSC20_FINAL_B' ||
        assistants.some((x, i) => x.generationRunId !== value.runs[i].id)
      )
        throw Error('SC20_ABA_CANONICAL_OR_IDENTITY');
      assertImmutablePrefix(first, value);
      await assertVisibleResponse(page, 'SC20_TEXT_B', 'SC20_TEXT_BSC20_FINAL_B');
      await assertVisibleResponse(page, 'SC20_TEXT_A', 'SC20_TEXT_ASC20_FINAL_A');
      return value;
    }, signal);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    fixture.assertComplete();
    if (fixture.events.filter((e) => e.type === 'accepted').length !== 2 || fixture.events.some((e) => e.type === 'unexpected'))
      throw Error('SC20_HIDDEN_REDISPATCH');
    proxy.assert();
    report.cases.push({
      kind: 'retired-run-original-wire-and-route-ABA',
      runs: final.runs.map((x) => x.id),
      assistants: final.messages.filter((x) => x.role === 'assistant').map((x) => x.id),
      originalEnvelopeReplays: proxy.state.staleReplays,
      noStaleMutation: true,
    });
    report.status = 'passed';
    report.dispatches = 2;
    await save();
    return report;
  } catch (error) {
    scenarioFailure = error;
    report.status = 'failed';
    report.failure = String(error.message).slice(0, 1024);
    await save();
    throw error;
  } finally {
    try {
      await replayHttp.close();
    } catch (error) {
      report.status = 'failed';
      report.cleanupFailure = String(error.message).slice(0, 512);
      await save();
      if (!scenarioFailure) throw error;
    } finally {
      await proxy.close();
    }
  }
}
