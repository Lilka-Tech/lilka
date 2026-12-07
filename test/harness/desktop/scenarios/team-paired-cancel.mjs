import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { seedTeamQualitySmoke } from '../fixtures/datasets/team-seed-api.ts';
import { startModelFixture } from '../fixtures/model-http/index.ts';
import { crashJournal, crashSnapshotDiagnostic, readCrashSnapshot } from './crash-matrix.mjs';
import { readConversation, submitThroughUi, until } from './local-campaign-utils.mjs';
import { messageText } from './quality-smoke.mjs';
import { assertGenerationResourceDiagnostics } from './resource-diagnostics.mjs';
import { assertTeamDatabaseOracle, teamModelScenario } from './team-quality-smoke.mjs';

const textFor = (id, worker) => ({
  prompt: `PAIR_${id}_PROMPT`,
  objective: `PAIR_${id}_OBJECTIVE`,
  task: `PAIR_${id}_TASK`,
  worker,
  leader: `PAIR_${id}_LEADER`,
  final: `PAIR_${id}_FINAL`,
});
export function pairedTeamScript(text, cancel) {
  const scenario = teamModelScenario(text);
  const worker = scenario.turns.find((turn) => turn.id === 'worker-finishes');
  worker.chunks = [
    { text: `PAIR_CONFIRMED_${text.task}` },
    { barrier: 'pair-worker-active' },
    ...Array.from({ length: Math.ceil(text.worker.length / 8192) }, (_, index) => ({ text: text.worker.slice(index * 8192, (index + 1) * 8192) })),
  ];
  if (cancel) worker.expectedOutcome = 'cancelled';
  else worker.chunks = [{ barrier: 'pair-worker-active' }, ...worker.chunks.slice(2)];
  return scenario;
}
async function hierarchy(databasePath, parentId) {
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  try {
    const leader = db.query('SELECT id FROM conversation_entity WHERE parentConversationId=? LIMIT 2').all(parentId);
    if (leader.length !== 1) throw Error('PAIR_LEADER_IDENTITY');
    const worker = db.query('SELECT id FROM conversation_entity WHERE parentConversationId=? LIMIT 2').all(leader[0].id);
    if (worker.length !== 1) throw Error('PAIR_WORKER_IDENTITY');
    const ids = [parentId, leader[0].id, worker[0].id];
    return {
      ids,
      users: db.query("SELECT id,generationRunId FROM message_entity WHERE role='user' AND conversationId IN (?,?,?) ORDER BY rowid").all(...ids),
      receipts: db
        .query(
          "SELECT id,json_extract(providerMetadata,'$.subagentDeliveryReceipt') receipt FROM message_entity WHERE conversationId IN (?,?,?) AND json_type(providerMetadata,'$.subagentDeliveryReceipt')='object'",
        )
        .all(...ids)
        .map((row) => ({ ...row, receipt: JSON.parse(row.receipt) })),
    };
  } finally {
    db.close();
  }
}
export function assertPairedCancellation(before, after, events) {
  if (JSON.stringify(before.ids) !== JSON.stringify(after.ids) || JSON.stringify(before.users) !== JSON.stringify(after.users) || after.receipts.length !== 2)
    throw Error('PAIR_CANCEL_IDENTITY');
  for (const receipt of after.receipts) {
    const old = before.receipts.find((row) => row.id === receipt.id);
    if (!old || old.receipt.receiptId !== receipt.receipt.receiptId || receipt.receipt.executionStatus !== 'cancelled') throw Error('PAIR_CANCEL_RECEIPT');
  }
  if (
    JSON.stringify(events.filter((e) => e.type === 'accepted').map((e) => e.turnId)) !==
      JSON.stringify(['parent-delegates', 'leader-delegates', 'worker-finishes']) ||
    !events.some((e) => e.type === 'cancelled' && e.turnId === 'worker-finishes') ||
    events.some((e) => e.type === 'unexpected')
  )
    throw Error('PAIR_CANCEL_REDISPATCH');
  return true;
}
/** First modular campaign is paired cancel. Long mixed ACP is a separate extension,
 * never falsely passed by these two HTTP workers. */
export async function verifyTeamPairedCancel(context, registerFixture, { workerBCharacters = 16384 } = {}) {
  const { page, client, environment, signal } = context,
    dbpath = environment.env.LILKA_DATABASE_PATH;
  const report = { scenario: 'C2-paired-cancel', status: 'running', engineCoverage: ['HTTP', 'HTTP'], longAcp: 'pending-normal-worker-engine-preflight' },
    save = () => writeFile(path.join(environment.paths.artifacts, 'team-paired-cancel.json'), JSON.stringify(report, null, 2));
  const fixtures = [],
    seeds = [],
    texts = [textFor('A', 'FORBIDDEN_AFTER_CANCEL'), textFor('B', '界'.repeat(workerBCharacters))];
  try {
    for (let index = 0; index < 2; index++) {
      const fixture = await startModelFixture({ scenario: pairedTeamScript(texts[index], index === 0) });
      fixtures.push(fixture);
      registerFixture(fixture);
      const workspace = path.join(environment.paths.workspaces, `pair-team-${index}`);
      await mkdir(workspace, { recursive: true });
      const seeded = await seedTeamQualitySmoke({ client, workspace, modelFixture: fixture, modelContextWindow: workerBCharacters > 16384 ? 131072 : 32768 });
      seeds.push(seeded);
    }
    for (let index = 0; index < 2; index++) {
      await submitThroughUi(page, seeds[index].projectId, seeds[index].conversationId, texts[index].prompt);
      await fixtures[index].waitForEvent((e) => e.type === 'barrier' && e.detail === 'pair-worker-active');
    }
    const beforeA = await hierarchy(dbpath, seeds[0].conversationId),
      beforeB = await hierarchy(dbpath, seeds[1].conversationId),
      rootA = await readConversation(dbpath, seeds[0].conversationId);
    report.hierarchy = { cancelledTeam: beforeA, otherTeam: beforeB };
    report.prefixDiagnostics = {
      expectedWorkerId: beforeA.ids[2],
      expectedPrefix: `PAIR_CONFIRMED_${texts[0].task}`,
      root: crashSnapshotDiagnostic(await readCrashSnapshot(dbpath, beforeA.ids[0])),
      leader: crashSnapshotDiagnostic(await readCrashSnapshot(dbpath, beforeA.ids[1])),
    };
    const confirmed = await until(async () => {
      const snapshot = await readCrashSnapshot(dbpath, beforeA.ids[2]);
      report.prefixDiagnostics.worker = crashSnapshotDiagnostic(snapshot);
      const rootSnapshot = await readCrashSnapshot(dbpath, beforeA.ids[0]);
      report.prefixDiagnostics.root = crashSnapshotDiagnostic(rootSnapshot);
      report.prefixDiagnostics.workerRootEvents = crashJournal(rootSnapshot)
        .parts.filter((part) => part.type === 'subagent-text-delta' && part.payload.subagentId === beforeA.ids[2])
        .slice(0, 128)
        .map((part) => ({ partIndex: part.partIndex, subagentId: part.payload.subagentId, textBytes: Buffer.byteLength(part.payload.text ?? '') }));
      if (crashJournal(snapshot).text !== `PAIR_CONFIRMED_${texts[0].task}`) throw Error('PAIR_WORKER_PREFIX_NOT_COMMITTED');
      return snapshot;
    }, signal);
    await client.messageRouter.cancelConversationGeneration.mutate({ conversationId: seeds[0].conversationId, runId: rootA.runs[0].id });
    await fixtures[0].waitForEvent((e) => e.type === 'cancelled' && e.turnId === 'worker-finishes');
    await until(async () => assertPairedCancellation(beforeA, await hierarchy(dbpath, seeds[0].conversationId), fixtures[0].events), signal);
    if (fixtures[1].events.some((e) => e.type === 'cancelled' || e.type === 'unexpected')) throw Error('PAIR_FOREIGN_CANCEL');
    const stillB = await hierarchy(dbpath, seeds[1].conversationId);
    if (JSON.stringify(beforeB.ids) !== JSON.stringify(stillB.ids) || JSON.stringify(beforeB.users) !== JSON.stringify(stillB.users))
      throw Error('PAIR_OTHER_TEAM_MUTATED');
    fixtures[1].releaseBarrier('pair-worker-active');
    const durableB = await until(
      () =>
        assertTeamDatabaseOracle(dbpath, seeds[1].conversationId, [{ prompt: texts[1].task, result: texts[1].worker }], texts[1], {
          projectId: seeds[1].projectId,
        }),
      signal,
    );
    fixtures[1].assertComplete();
    await page.evaluate((route) => {
      location.hash = route;
    }, `#/projects/${seeds[1].projectId}/work?conversation=${seeds[1].conversationId}`);
    await page.getByText(texts[1].final, { exact: true }).last().waitFor({ state: 'visible' });
    for (let tick = 0; tick < 15; tick++) {
      signal?.throwIfAborted();
      await new Promise((resolve) => setTimeout(resolve, 100));
      assertPairedCancellation(beforeA, await hierarchy(dbpath, seeds[0].conversationId), fixtures[0].events);
    }
    report.status = 'passed';
    report.cancelledTeam = { ids: beforeA.ids, receipts: 2 };
    report.otherTeam = { ids: beforeB.ids, durable: durableB, characters: workerBCharacters };
    const cancelledWorker = await readCrashSnapshot(dbpath, beforeA.ids[2]);
    if (
      crashJournal(cancelledWorker).text !== crashJournal(confirmed).text ||
      messageText(cancelledWorker.messages.find((row) => row.role === 'assistant') ?? { content: '' }) !== crashJournal(confirmed).text
    )
      throw Error('PAIR_WORKER_CANONICAL_PREFIX_LOST');
    report.workerConfirmedCharacters = crashJournal(confirmed).text.length;
    report.resources = assertGenerationResourceDiagnostics(await client.messageRouter.queryGenerationResourceDiagnostics.query());
    await save();
    return report;
  } catch (error) {
    report.status = 'failed';
    report.failure = error.message;
    await save();
    throw error;
  }
}
