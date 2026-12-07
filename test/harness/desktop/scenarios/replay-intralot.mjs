import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { seedQualitySmoke } from '../fixtures/datasets/seed-api.ts';
import { startModelFixture } from '../fixtures/model-http/index.ts';
import { assertImmutablePrefix, committedText, readConversation, submitThroughUi, until } from './local-campaign-utils.mjs';
export function replayCursor(event) {
  const cursor = event.cursor ?? event;
  if (typeof cursor.executionId !== 'string' || !Number.isSafeInteger(cursor.sequence) || !Number.isSafeInteger(cursor.partIndex))
    throw Error('INTRALOT_CURSOR_INVALID');
  return { executionId: cursor.executionId, afterSequence: cursor.sequence, afterPartIndex: cursor.partIndex };
}
export function assertExactReplaySuffix(page, cursor, expectedIds) {
  const ids = page.events.map((event) => `${event.cursor.executionId}:${event.cursor.sequence}:${event.cursor.partIndex}`);
  if (JSON.stringify(ids) !== JSON.stringify(expectedIds)) throw Error('INTRALOT_SUFFIX_NOT_EXACT');
  if (
    page.events.some(
      (event) =>
        event.cursor.executionId !== cursor.executionId ||
        event.cursor.sequence < cursor.afterSequence ||
        (event.cursor.sequence === cursor.afterSequence && event.cursor.partIndex <= cursor.afterPartIndex),
    )
  )
    throw Error('INTRALOT_PREFIX_REPLAYED');
  return ids;
}
export function collectIntralotUiBlocks(root) {
  const walker = root.ownerDocument.createTreeWalker(root, 4),
    blocks = [];
  let node;
  while ((node = walker.nextNode())) {
    const value = node.textContent ?? '';
    if (!value.includes('INTRALOT_')) continue;
    const kind = node.parentElement?.closest('[data-reasoning-part]') ? 'reasoning' : 'text',
      last = blocks.at(-1);
    if (last?.kind === kind) last.text = (last.text + value).slice(0, 1024);
    else blocks.push({ kind, text: value.slice(0, 1024) });
    if (blocks.length >= 16) break;
  }
  return blocks;
}
export function assertIntralotUiBlocks(blocks) {
  const expected = [
    { kind: 'text', text: 'INTRALOT_A' },
    { kind: 'reasoning', text: 'INTRALOT_REASONING' },
    { kind: 'text', text: 'INTRALOT_BINTRALOT_FINAL' },
  ];
  if (JSON.stringify(blocks) !== JSON.stringify(expected)) throw Error('INTRALOT_UI_SEMANTIC_BLOCKS_NOT_EXACT');
  return blocks;
}
/** Real public conversation replay API. This explicitly proves transport cursor,
 * not an internal UI partial-batch cursor it does not expose. */
export async function verifyReplayIntralot(context, registerFixture) {
  const { page, client, environment, signal } = context;
  const prompt = 'INTRALOT_PUBLIC_API_PROMPT',
    a = 'INTRALOT_A',
    b = 'INTRALOT_B',
    final = 'INTRALOT_FINAL';
  const fixture = await startModelFixture({
    scenario: {
      id: 'intralot-public',
      turns: [
        {
          id: 'run',
          expect: { model: 'fixture-model', lastUserMessage: prompt, stream: true },
          chunks: [{ text: a }, { reasoning: 'INTRALOT_REASONING' }, { text: b }, { barrier: 'semantic-batch-held' }, { text: final }],
        },
      ],
    },
  });
  registerFixture(fixture);
  const workspace = path.join(environment.paths.workspaces, 'replay-intralot');
  await mkdir(workspace, { recursive: true });
  const seeded = await seedQualitySmoke({ client, workspace, modelFixture: fixture }),
    conversationId = seeded.http.conversationId;
  const report = {
      scenario: 'C3-intralot',
      status: 'running',
      uiPartialBatchCursor: false,
      protocolCursor: true,
      abaUi: 'pending-public-owner-contract',
      longHistory: 'pending-next-module',
      dualTaskObservers: 'pending-product-surface-map',
    },
    save = () => writeFile(path.join(environment.paths.artifacts, 'replay-intralot.json'), JSON.stringify(report, null, 2));
  try {
    await submitThroughUi(page, seeded.projectId, conversationId, prompt);
    await fixture.waitForEvent((e) => e.type === 'barrier' && e.detail === 'semantic-batch-held');
    const before = await until(async () => {
      const snapshot = await readConversation(environment.env.LILKA_DATABASE_PATH, conversationId);
      if (committedText(snapshot) !== a + b) throw Error('SEMANTICS_NOT_COMMITTED');
      const batch = snapshot.batches.find((row) => JSON.parse(row.body).length > 1);
      if (!batch) throw Error('INTRALOT_NOT_PRODUCED_SAME_BATCH');
      return snapshot;
    }, signal);
    const runId = before.runs[0].id,
      first = await client.messageRouter.queryConversationGenerationReplayPage.query({ conversationId, runId });
    const pair = first.events.findIndex((event, index) => first.events[index + 1]?.cursor.sequence === event.cursor.sequence);
    if (pair < 0) throw Error('INTRALOT_RPC_NO_MULTI_PART_BATCH');
    const applied = first.events[pair],
      cursor = replayCursor(applied),
      expected = first.events.slice(pair + 1).map((event) => `${event.cursor.executionId}:${event.cursor.sequence}:${event.cursor.partIndex}`);
    const suffix = await client.messageRouter.queryConversationGenerationReplayPage.query({ conversationId, runId, ...cursor });
    assertExactReplaySuffix(suffix, cursor, expected);
    let foreignRejected = false;
    try {
      await client.messageRouter.queryConversationGenerationReplayPage.query({
        conversationId,
        runId,
        executionId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
        afterSequence: 0,
        afterPartIndex: 0,
      });
    } catch {
      foreignRejected = true;
    }
    if (!foreignRejected) throw Error('INVALID_EPOCH_NOT_EXPLICIT');
    fixture.releaseBarrier('semantic-batch-held');
    const after = await until(async () => {
      const value = await readConversation(environment.env.LILKA_DATABASE_PATH, conversationId);
      if (value.runs[0]?.status !== 'completed' || committedText(value) !== a + b + final) throw Error('INTRALOT_TERMINAL_PENDING');
      return value;
    }, signal);
    assertImmutablePrefix(before, after);
    fixture.assertComplete();
    if (fixture.events.filter((event) => event.type === 'accepted').length !== 1) throw Error('INTRALOT_MODEL_RERUN');
    // UI assertion observes actual final text; reasoning is separately semantic data.
    const assistant = page.locator('article.lk-agent-response').filter({ hasText: a });
    const collect = async () => {
      const count = await assistant.count();
      report.uiStructure = { assistantCount: count, blocks: [] };
      if (count !== 1) throw Error('INTRALOT_UI_ASSISTANT_NOT_UNIQUE');
      const visible = await assistant.isVisible();
      const visibleParts = await Promise.all([a, 'INTRALOT_REASONING', b + final].map((text) => assistant.getByText(text, { exact: true }).isVisible()));
      report.uiStructure = { assistantCount: count, visible, visibleParts, blocks: [] };
      if (!visible || visibleParts.some((value) => !value)) throw Error('INTRALOT_UI_BLOCK_NOT_VISIBLE');
      const blocks = await assistant.evaluate(collectIntralotUiBlocks);
      report.uiStructure = { assistantCount: count, visible, visibleParts, blocks };
      return assertIntralotUiBlocks(blocks);
    };
    await until(collect, signal, 20000);
    report.status = 'passed';
    report.acceptanceScope = 'public-partIndex-cursor-and-actual-ui-final';
    report.cursor = cursor;
    report.suffixIds = expected;
    report.invalidEpochRejected = true;
    report.dispatches = 1;
    await save();
    return report;
  } catch (error) {
    report.status = 'failed';
    report.failure = error.message;
    await save();
    throw error;
  }
}
