import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { seedTeamQualitySmoke } from '../fixtures/datasets/team-seed-api.ts';
import { startModelFixture } from '../fixtures/model-http/index.ts';
import { crashJournal, crashSnapshotDiagnostic, readCrashSnapshot } from './crash-matrix.mjs';
import { assertImmutablePrefix, submitThroughUi, until } from './local-campaign-utils.mjs';
import { messageText } from './quality-smoke.mjs';
import { teamModelScenario } from './team-quality-smoke.mjs';

export const INLINE_RESTART_PREFIX = 'INLINE_CHILD_RESTART_CONFIRMED_界🙂';
const text = {
  prompt: 'INLINE_RESTART_PROMPT',
  objective: 'INLINE_RESTART_OBJECTIVE',
  task: 'INLINE_RESTART_TASK',
  worker: 'FORBIDDEN_INLINE_RESTART_TAIL',
  leader: 'FORBIDDEN_INLINE_LEADER',
  final: 'FORBIDDEN_INLINE_PARENT',
};
export function inlineRestartScenario() {
  const scenario = teamModelScenario(text);
  scenario.id = 'inline-child-real-restart';
  scenario.turns = scenario.turns.slice(0, 3);
  const worker = scenario.turns[2];
  worker.expectedOutcome = 'cancelled';
  worker.chunks = [{ text: INLINE_RESTART_PREFIX }, { barrier: 'inline-child-restart-held' }, { text: text.worker }];
  return scenario;
}
async function topology(databasePath, rootId) {
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  try {
    const child = (parent) => {
      const rows = db.query('SELECT id FROM conversation_entity WHERE parentConversationId=? LIMIT 2').all(parent);
      if (rows.length !== 1) throw Error('INLINE_RESTART_CHILD_TOPOLOGY');
      return rows[0].id;
    };
    const leader = child(rootId),
      worker = child(leader),
      ids = [rootId, leader, worker];
    const users = db
      .query("SELECT id,conversationId,generationRunId FROM message_entity WHERE role='user' AND conversationId IN (?,?,?) ORDER BY rowid LIMIT 9")
      .all(...ids);
    const receipts = db
      .query(
        "SELECT id,conversationId,json_extract(providerMetadata,'$.subagentDeliveryReceipt') receipt FROM message_entity WHERE conversationId IN (?,?,?) AND json_type(providerMetadata,'$.subagentDeliveryReceipt')='object' ORDER BY rowid LIMIT 5",
      )
      .all(...ids)
      .map((row) => ({ ...row, receipt: JSON.parse(row.receipt) }));
    const calls = db
      .query(
        'SELECT c.id,c.executionId,c.status,t.conversationId FROM execution_model_call_entity c JOIN execution_trace_entity t ON t.id=c.executionId WHERE t.conversationId IN (?,?,?) ORDER BY c.rowid LIMIT 33',
      )
      .all(...ids);
    const traces = db
      .query('SELECT id,conversationId,generationRunId,projectId,status FROM execution_trace_entity WHERE conversationId IN (?,?,?) ORDER BY rowid LIMIT 9')
      .all(...ids);
    if (users.length !== 3 || receipts.length !== 2 || calls.length > 32) throw Error('INLINE_RESTART_METADATA_CAPACITY_OR_IDENTITIES');
    return { ids, users, receipts, calls, traces };
  } finally {
    db.close();
  }
}
const identity = (rows) => rows.map((row) => ({ id: row.id, conversationId: row.conversationId, generationRunId: row.generationRunId }));
function receiptIdentity(rows) {
  return rows.map((row) => ({
    id: row.id,
    conversationId: row.conversationId,
    receiptId: row.receipt.receiptId,
    generationRunId: row.receipt.generationRunId,
  }));
}
function callIdentity(rows) {
  return rows.map((row) => ({ id: row.id, executionId: row.executionId, conversationId: row.conversationId }));
}
function traceIdentity(rows) {
  return rows.map((row) => ({ id: row.id, conversationId: row.conversationId, generationRunId: row.generationRunId, projectId: row.projectId }));
}
export function assertInlineJournalTopology(state, projectId) {
  if (state.traces.length !== 3 || state.calls.length !== 3) throw Error('INLINE_RESTART_EVERY_ACTOR_MUST_HAVE_OWN_JOURNAL');
  for (const id of state.ids) {
    const traces = state.traces.filter((row) => row.conversationId === id),
      calls = state.calls.filter((row) => row.conversationId === id),
      user = state.users.find((row) => row.conversationId === id);
    if (
      traces.length !== 1 ||
      calls.length !== 1 ||
      traces[0].projectId !== projectId ||
      traces[0].generationRunId !== user?.generationRunId ||
      calls[0].executionId !== traces[0].id
    )
      throw Error('INLINE_RESTART_JOURNAL_OWNER_MISMATCH');
    if (traces[0].status !== 'running' || !['sent', 'streaming'].includes(calls[0].status)) throw Error('INLINE_RESTART_ACTIVE_ATTEMPT_NOT_RECORDED');
  }
}
export function assertInlineRestartRecovery({ before, after, workerBefore, workerAfter, events }) {
  if (
    JSON.stringify(before.ids) !== JSON.stringify(after.ids) ||
    JSON.stringify(identity(before.users)) !== JSON.stringify(identity(after.users)) ||
    JSON.stringify(receiptIdentity(before.receipts)) !== JSON.stringify(receiptIdentity(after.receipts))
  )
    throw Error('INLINE_RESTART_IDENTITY_CHANGED');
  if (before.receipts.length !== 2 || after.receipts.length !== 2 || after.receipts.some((row) => row.receipt.executionStatus !== 'failed'))
    throw Error('INLINE_RESTART_RECEIPTS_NOT_TERMINAL');
  if (
    JSON.stringify(callIdentity(before.calls)) !== JSON.stringify(callIdentity(after.calls)) ||
    after.calls.some((row) => !['failed', 'cancelled', 'abandoned'].includes(row.status))
  )
    throw Error('INLINE_RESTART_MODEL_CALL_REDISPATCH_OR_ACTIVE');
  if (JSON.stringify(traceIdentity(before.traces)) !== JSON.stringify(traceIdentity(after.traces)) || after.traces.some((row) => row.status !== 'failed'))
    throw Error('INLINE_RESTART_TRACE_REDISPATCH_OR_ACTIVE');
  assertImmutablePrefix(workerBefore, workerAfter);
  const journal = crashJournal(workerAfter),
    workerUser = before.users.find((row) => row.conversationId === before.ids[2]);
  const assistants = workerAfter.messages.filter((row) => row.role === 'assistant');
  if (
    journal.text !== INLINE_RESTART_PREFIX ||
    assistants.length !== 1 ||
    assistants[0].lifecycleStatus !== 'failed' ||
    assistants[0].generationRunId !== workerUser?.generationRunId ||
    messageText(assistants[0]) !== journal.text
  )
    throw Error('INLINE_RESTART_CANONICAL_PREFIX_NOT_RECOVERED');
  for (let index = 0; index < 2; index++) {
    const sourceId = before.ids[index],
      targetId = before.ids[index + 1],
      targetUser = before.users.find((row) => row.conversationId === targetId);
    const receipts = after.receipts.filter((row) => row.conversationId === sourceId && row.receipt.subagentId === targetId);
    if (receipts.length !== 1) throw Error('INLINE_RESTART_RECEIPT_PROVENANCE');
    const row = receipts[0],
      receipt = row.receipt;
    if (
      receipt.sourceMessageId !== row.id ||
      receipt.messageId !== targetUser?.id ||
      receipt.generationRunId !== targetUser?.generationRunId ||
      receipt.conversationId !== targetId ||
      receipt.conversationMessage?.sourceConversationId !== sourceId ||
      receipt.conversationMessage?.targetConversationId !== targetId
    )
      throw Error('INLINE_RESTART_RECEIPT_PROVENANCE');
    if (index === 1 && receipt.text !== journal.text) throw Error('INLINE_RESTART_RECEIPT_PREFIX_LOST');
  }
  const accepted = events.filter((event) => event.type === 'accepted').map((event) => event.turnId);
  if (
    JSON.stringify(accepted) !== JSON.stringify(['parent-delegates', 'leader-delegates', 'worker-finishes']) ||
    events.some((event) => event.type === 'unexpected') ||
    !events.some((event) => event.type === 'cancelled' && event.turnId === 'worker-finishes')
  )
    throw Error('INLINE_RESTART_HTTP_REDISPATCH');
  return {
    assistantId: assistants[0].id,
    generationRunId: workerUser.generationRunId,
    confirmedBytes: Buffer.byteLength(journal.text),
    modelCallIds: after.calls.map((row) => row.id),
    receiptIds: after.receipts.map((row) => row.receipt.receiptId),
  };
}

/** Two real owned SIGKILL/boot cycles. Recovery may read storage; it must never dispatch a provider or tool again. */
export async function verifyInlineChildRestart(context, registerFixture) {
  let { page, client } = context;
  const { environment, signal, restartApp } = context,
    databasePath = environment.env.LILKA_DATABASE_PATH;
  if (typeof restartApp !== 'function') throw Error('INLINE_RESTART_OWNED_RESTART_REQUIRED');
  const report = { scenario: 'inline-child-restart', status: 'running', restarts: [], realProvider: false };
  const save = () => writeFile(path.join(environment.paths.artifacts, 'inline-child-restart.json'), JSON.stringify(report, null, 2));
  const fixture = await startModelFixture({ scenario: inlineRestartScenario() });
  registerFixture(fixture);
  const workspace = path.join(environment.paths.workspaces, 'inline-child-restart');
  await mkdir(workspace, { recursive: true });
  const seeded = await seedTeamQualitySmoke({ client, workspace, modelFixture: fixture });
  try {
    await submitThroughUi(page, seeded.projectId, seeded.conversationId, text.prompt);
    await fixture.waitForEvent((event) => event.type === 'barrier' && event.detail === 'inline-child-restart-held');
    const before = await until(async () => {
      const state = await topology(databasePath, seeded.conversationId);
      report.lastTopology = state;
      assertInlineJournalTopology(state, seeded.projectId);
      return state;
    }, signal);
    const workerBefore = await until(async () => {
      const state = await readCrashSnapshot(databasePath, before.ids[2]);
      report.beforeWorker = crashSnapshotDiagnostic(state);
      if (crashJournal(state).text !== INLINE_RESTART_PREFIX) throw Error('INLINE_RESTART_CHILD_PREFIX_NOT_COMMITTED');
      return state;
    }, signal);
    report.beforeTopology = before;
    await save();
    let assistantId;
    for (let restart = 1; restart <= 2; restart++) {
      ({ page, client } = await restartApp({ termination: 'kill-owned' }));
      await until(async () => {
        const run = await client.messageRouter.queryLatestConversationGeneration.query({ conversationId: seeded.conversationId });
        if (run?.status !== 'error' || run.errorCode !== 'runtime_restart') throw Error('INLINE_RESTART_ROOT_RECOVERY_PENDING');
        return run;
      }, signal);
      const result = await until(
        async () => {
          const after = await topology(databasePath, seeded.conversationId),
            workerAfter = await readCrashSnapshot(databasePath, before.ids[2]);
          report.lastWorker = crashSnapshotDiagnostic(workerAfter);
          report.lastTopology = after;
          return assertInlineRestartRecovery({ before, after, workerBefore, workerAfter, events: fixture.events });
        },
        signal,
        30000,
      );
      if (assistantId && result.assistantId !== assistantId) throw Error('INLINE_RESTART_SECOND_BOOT_DUPLICATE_ASSISTANT');
      assistantId = result.assistantId;
      await page.evaluate((route) => {
        location.hash = route;
      }, `#/projects/${seeded.projectId}/work?conversation=${before.ids[2]}`);
      await page.getByText(INLINE_RESTART_PREFIX, { exact: true }).last().waitFor({ state: 'visible', timeout: 20000 });
      for (let tick = 0; tick < 15; tick++) {
        signal?.throwIfAborted();
        await new Promise((resolve) => setTimeout(resolve, 100));
        if (fixture.events.filter((event) => event.type === 'accepted').length !== 3 || fixture.events.some((event) => event.type === 'unexpected'))
          throw Error('INLINE_RESTART_LATE_REDISPATCH');
      }
      report.restarts.push({ restart, uiObserved: true, ...result });
      await save();
    }
    fixture.assertComplete();
    report.status = 'passed';
    await save();
    return report;
  } catch (error) {
    report.status = 'failed';
    report.failure = error.message;
    await save();
    throw error;
  }
}
