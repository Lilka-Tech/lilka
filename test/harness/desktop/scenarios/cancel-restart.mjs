import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { seedQualitySmoke } from '../fixtures/datasets/seed-api.ts';
import { startModelFixture } from '../fixtures/model-http/index.ts';
import { messageText } from './quality-smoke.mjs';

export const CANCEL_RESTART_TURNS = [
  {
    id: 'cancel',
    prompt: 'HARNESS_CANCEL_IN_FLIGHT',
    prefix: 'CANCEL_DURABLE_PREFIX',
    barrier: 'cancel-held',
  },
  {
    id: 'restart',
    prompt: 'HARNESS_RESTART_IN_FLIGHT',
    prefix: 'RESTART_DURABLE_PREFIX',
    barrier: 'restart-held',
  },
  {
    id: 'after',
    prompt: 'HARNESS_EXPLICIT_AFTER_RESTART',
    prefix: 'AFTER_RESTART_COMPLETED',
  },
];
const forbidden = 'FORBIDDEN_TAIL_AFTER_INTERRUPTION';
async function eventually(operation, signal, timeoutMs = 15_000) {
  const until = performance.now() + timeoutMs;
  let last;
  while (performance.now() < until) {
    signal.throwIfAborted();
    try {
      return await operation();
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw last ?? new Error('CANCEL_RESTART_ORACLE_DEADLINE');
}
async function databaseSnapshot(databasePath, conversationId) {
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  try {
    return {
      batches: db
        .query(
          'SELECT b.id,b.modelCallId,b.partIndexStart,b.partIndexEnd,b.digest,b.body,t.generationRunId FROM response_part_batch_entity b JOIN execution_trace_entity t ON t.id=b.executionId WHERE t.conversationId=? ORDER BY b.createdAt,b.partIndexStart',
        )
        .all(conversationId),
      runs: db
        .query('SELECT id,status,errorCode,canResend FROM conversation_generation_run_entity WHERE conversationId=? ORDER BY rowid')
        .all(conversationId),
      messages: db
        .query('SELECT id,role,content,lifecycleStatus,generationRunId FROM message_entity WHERE conversationId=? ORDER BY rowid')
        .all(conversationId),
    };
  } finally {
    db.close();
  }
}
function assertJournalPrefix(snapshot, prefix, runId) {
  const batches = snapshot.batches.filter((batch) => batch.generationRunId === runId);
  const text = batches
    .flatMap((batch) => JSON.parse(batch.body))
    .filter((part) => ['text', 'text-delta'].includes(part.type))
    .map((part) => part.payload.text ?? part.payload.textDelta ?? part.payload.delta ?? '')
    .join('');
  if (text !== prefix) throw new Error(`Journal prefix mismatch: ${JSON.stringify(text)}`);
  return batches.map(({ id, digest, modelCallId, partIndexStart, partIndexEnd }) => ({
    id,
    digest,
    modelCallId,
    partIndexStart,
    partIndexEnd,
  }));
}
function assertPrefix(snapshot, prefix, runId) {
  const assistants = snapshot.messages.filter((message) => message.role === 'assistant' && message.generationRunId === runId);
  if (assistants.length !== 1 || messageText(assistants[0]) !== prefix) throw new Error(`Durable prefix mismatch: ${JSON.stringify(assistants)}`);
  if (snapshot.messages.some((message) => messageText(message).includes(forbidden))) throw new Error('Interrupted tail persisted');
  return assistants[0].id;
}

/** Real renderer submit, provider HTTP, backend cancellation, same-file SQLite restart. */
export async function verifyCancelRestart(context, registerFixture) {
  let { page, client } = context;
  const { environment, signal, restartApp, mark } = context;
  const fixture = await startModelFixture({
    scenario: {
      id: 'packaged-cancel-restart',
      model: 'fixture-model',
      turns: CANCEL_RESTART_TURNS.map((turn) => ({
        id: turn.id,
        expect: {
          model: 'fixture-model',
          lastUserMessage: turn.prompt,
          stream: true,
        },
        chunks: [{ text: turn.prefix }, ...(turn.barrier ? [{ barrier: turn.barrier }, { text: forbidden }] : [])],
        expectedOutcome: turn.barrier ? 'cancelled' : 'completed',
      })),
    },
  });
  registerFixture(fixture);
  const workspace = path.join(environment.paths.workspaces, 'cancel-restart');
  await mkdir(workspace, { recursive: true });
  const seeded = await seedQualitySmoke({
    client,
    workspace,
    modelFixture: fixture,
  });
  const conversationId = seeded.http.conversationId;
  const databasePath = environment.env.LILKA_DATABASE_PATH;
  const route = `#/projects/${seeded.projectId}/work?conversation=${conversationId}`;
  const navigate = async () => {
    await page.evaluate((value) => {
      location.hash = value;
    }, route);
  };
  await navigate();
  const submit = async (turn) => {
    const composer = page.getByRole('textbox', {
      name: /^(Message|Mensagem)$/i,
    });
    await composer.waitFor({ state: 'visible', timeout: 20_000 });
    await composer.fill(turn.prompt);
    await page.getByRole('button', { name: /^(Send|Enviar)$/i }).click();
    await fixture.waitForEvent((event) => event.turnId === turn.id && event.type === (turn.barrier ? 'barrier' : 'completed'), { timeoutMs: 20_000 });
    await eventually(
      async () => {
        const matches = page.getByText(turn.prefix, { exact: true });
        if ((await matches.count()) !== 1) throw new Error('Expected one visible semantic prefix, without duplicate bubbles');
        await matches.waitFor({ state: 'visible', timeout: 1000 });
      },
      signal,
      20_000,
    );
    return eventually(async () => {
      const snapshot = await databaseSnapshot(databasePath, conversationId);
      const run = snapshot.runs.at(-1);
      if (!run) throw new Error('Run not durable');
      assertJournalPrefix(snapshot, turn.prefix, run.id);
      return run;
    }, signal);
  };
  const cancelledRun = await submit(CANCEL_RESTART_TURNS[0]);
  const cancelled = await client.messageRouter.cancelConversationGeneration.mutate({
    runId: cancelledRun.id,
    conversationId,
  });
  if (cancelled.status !== 'cancelled') throw new Error(`Cancel returned ${cancelled.status}`);
  await fixture.waitForEvent((event) => event.turnId === 'cancel' && event.type === 'cancelled');
  fixture.releaseBarrier('cancel-held');
  const afterCancel = await eventually(async () => {
    const snapshot = await databaseSnapshot(databasePath, conversationId);
    assertPrefix(snapshot, CANCEL_RESTART_TURNS[0].prefix, cancelledRun.id);
    return snapshot;
  }, signal);
  const cancelledMessageId = assertPrefix(afterCancel, CANCEL_RESTART_TURNS[0].prefix, cancelledRun.id);
  if (afterCancel.runs[0]?.status !== 'cancelled') throw new Error('Cancellation not committed');
  mark('cancel-restart-cancel-durable');

  const interruptedRun = await submit(CANCEL_RESTART_TURNS[1]);
  const before = await databaseSnapshot(databasePath, conversationId);
  const journalIdentity = assertJournalPrefix(before, CANCEL_RESTART_TURNS[1].prefix, interruptedRun.id);
  ({ page, client } = await restartApp());
  await fixture.waitForEvent((event) => event.turnId === 'restart' && event.type === 'cancelled');
  fixture.releaseBarrier('restart-held');
  await navigate();
  const reconciled = await eventually(async () => {
    const run = await client.messageRouter.queryLatestConversationGeneration.query({
      conversationId,
    });
    if (run?.runId !== interruptedRun.id || run.status !== 'error' || run.errorCode !== 'runtime_restart' || !run.canResend)
      throw new Error(`Restart reconciliation mismatch: ${JSON.stringify(run)}`);
    return run;
  }, signal);
  await eventually(
    async () => {
      const matches = page.getByText(CANCEL_RESTART_TURNS[1].prefix, { exact: true });
      if ((await matches.count()) !== 1) throw new Error('Restart produced duplicate or missing prefix bubbles');
      await matches.waitFor({ state: 'visible', timeout: 1000 });
    },
    signal,
    20_000,
  );
  const afterRestart = await eventually(async () => {
    const snapshot = await databaseSnapshot(databasePath, conversationId);
    assertPrefix(snapshot, CANCEL_RESTART_TURNS[1].prefix, interruptedRun.id);
    return snapshot;
  }, signal);
  if (
    assertPrefix(afterRestart, CANCEL_RESTART_TURNS[0].prefix, cancelledRun.id) !== cancelledMessageId ||
    JSON.stringify(assertJournalPrefix(afterRestart, CANCEL_RESTART_TURNS[1].prefix, interruptedRun.id)) !== JSON.stringify(journalIdentity)
  )
    throw new Error('Restart changed canonical or journal identities');
  if (fixture.events.filter((event) => event.type === 'accepted').length !== 2 || afterRestart.runs.length !== 2)
    throw new Error('Restart dispatched an unsolicited model request');
  // Observe longer than the former 750ms renderer auto-resume delay before any explicit send.
  for (let tick = 0; tick < 15; tick++) {
    signal.throwIfAborted();
    await new Promise((resolve) => setTimeout(resolve, 100));
    if (fixture.events.some((event) => event.type === 'unexpected') || fixture.events.filter((event) => event.type === 'accepted').length !== 2)
      throw new Error('Restart dispatched a hidden provider request during quiescence');
  }
  mark('cancel-restart-reconciled-no-redispatch');
  const completedRun = await submit(CANCEL_RESTART_TURNS[2]);
  await eventually(async () => {
    const snapshot = await databaseSnapshot(databasePath, conversationId);
    if (snapshot.runs.at(-1)?.status !== 'completed') throw new Error('Post-restart run not completed');
    assertPrefix(snapshot, CANCEL_RESTART_TURNS[2].prefix, completedRun.id);
    if (snapshot.runs.length !== 3 || snapshot.messages.length !== 6) throw new Error('Unexpected durable dispatch/message count');
    return snapshot;
  }, signal);
  fixture.assertComplete();
  return {
    status: 'passed',
    conversationId,
    runIds: [cancelledRun.id, interruptedRun.id, completedRun.id],
    cancellation: 'backend-api-durable-prefix-no-tail',
    restart: 'owned-process-stop-and-same-private-database',
    reconciled: {
      status: reconciled.status,
      errorCode: reconciled.errorCode,
      canResend: reconciled.canResend,
    },
    realUiSubmit: true,
    independentSqliteOracle: true,
    unsolicitedDispatches: 0,
    realModels: false,
    realAcps: false,
  };
}
