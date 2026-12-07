import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { acpProviderWorkIdentity } from '../fixtures/datasets/acp-local-seed.mjs';
import { seedRawOrphanPressure } from '../fixtures/datasets/raw-orphan-pressure.mjs';
import { until } from './acp-local-ui.mjs';
export async function readRawOrphanState(database, conversationId) {
  const { Database } = await import('bun:sqlite');
  const db = new Database(database, { readonly: true });
  try {
    return {
      users: db
        .query("SELECT id,conversationId,generationRunId,actorUserId FROM message_entity WHERE conversationId=? AND role='user' ORDER BY rowid LIMIT 2")
        .all(conversationId),
      run: db
        .query('SELECT id,status,errorCode,canResend FROM conversation_generation_run_entity WHERE conversationId=? ORDER BY rowid LIMIT 2')
        .all(conversationId),
      assistant: db
        .query(
          "SELECT id,conversationId,generationRunId,executionId,modelCallId,actorUserId,lifecycleStatus,CASE WHEN length(CAST(content AS BLOB))<=4096 THEN content END content,CASE WHEN length(CAST(streamParts AS BLOB))<=2048 THEN streamParts END streamParts FROM message_entity WHERE conversationId=? AND role='assistant' ORDER BY rowid LIMIT 2",
        )
        .all(conversationId),
      trace: db
        .query('SELECT id,status,generationRunId,projectId,principalId FROM execution_trace_entity WHERE conversationId=? ORDER BY rowid LIMIT 2')
        .all(conversationId),
      call: db
        .query(
          'SELECT c.id,c.executionId,c.status FROM execution_model_call_entity c JOIN execution_trace_entity t ON t.id=c.executionId WHERE t.conversationId=? ORDER BY c.rowid LIMIT 2',
        )
        .all(conversationId),
    };
  } finally {
    db.close();
  }
}
export function assertRawOrphanRecovered(expected, state, journal) {
  const u = state.users[0],
    a = state.assistant[0],
    r = state.run[0],
    t = state.trace[0],
    c = state.call[0];
  if (
    state.users.length !== 1 ||
    !u ||
    u.id !== expected.userId ||
    u.conversationId !== expected.conversationId ||
    u.generationRunId !== expected.generationRunId ||
    u.actorUserId !== expected.principalId ||
    state.assistant.length !== 1 ||
    state.run.length !== 1 ||
    state.trace.length !== 1 ||
    state.call.length !== 1 ||
    !a ||
    a.id !== expected.messageId ||
    a.conversationId !== expected.conversationId ||
    a.generationRunId !== expected.generationRunId ||
    a.executionId !== expected.executionId ||
    a.modelCallId !== expected.callId ||
    a.actorUserId !== expected.principalId ||
    a.lifecycleStatus !== 'failed' ||
    JSON.parse(a.content) !== 'PRESSURE_ACP_PREFIXPRESSURE_ACP_FINAL' ||
    r.id !== expected.generationRunId ||
    r.status !== 'error' ||
    ![1, true].includes(r.canResend) ||
    r.errorCode !== 'runtime_restart' ||
    t.id !== expected.executionId ||
    t.status !== 'failed' ||
    t.generationRunId !== expected.generationRunId ||
    t.projectId !== expected.projectId ||
    t.principalId !== expected.principalId ||
    c.id !== expected.callId ||
    c.executionId !== expected.executionId ||
    c.status !== 'abandoned'
  )
    throw Error('RAW_ORPHAN_BOOT_IDENTITY_OR_TERMINAL');
  if (
    JSON.stringify(JSON.parse(a.streamParts)) !== JSON.stringify([expected.source]) ||
    journal.batches !== expected.batches ||
    journal.parts !== expected.parts ||
    journal.ledgerSha256 !== expected.ledgerSha256 ||
    journal.counts.partsSha256 !== expected.partsSha256 ||
    journal.counts.nativeResults !== 2000
  )
    throw Error('RAW_ORPHAN_TRANSCRIPT_CHANGED');
  return true;
}
/** Stopped-DB confirmed-prefix fixture, explicitly not a literal provider crash. */
export async function verifyRawOrphanPressure(context, seed, fixture, { verifyDetails, verifyExports, createJournalOracle, visitJournal, readTerminal }) {
  const database = context.environment.env.LILKA_DATABASE_PATH,
    beforeWork = acpProviderWorkIdentity(fixture.events),
    beforeAccepted = fixture.acceptedSequence.length;
  const { Database } = await import('bun:sqlite');
  const db = new Database(database, { readonly: true });
  let principalId;
  try {
    principalId = db.query("SELECT actorUserId FROM message_entity WHERE conversationId=? AND role='user' LIMIT 1").get(seed.conversationId)?.actorUserId;
  } finally {
    db.close();
  }
  if (!principalId) throw Error('RAW_ORPHAN_ACTUAL_PRINCIPAL_REQUIRED');
  await fixture.health();
  const conversation = await context.client.conversationRouter.createConversation.mutate({
    title: 'Private RAW orphan 2000x4096',
    kind: 'agent',
    surface: 'chat',
    targetId: seed.agentId,
    projectId: seed.projectId,
  });
  const localSeed = { ...seed, conversationId: conversation.id };
  let expected;
  const phases = [];
  const restart = await context.restartApp({
    fixtureId: 'raw-orphan-2000x4096-v1',
    prepareStoppedDatabase: async ({ databasePath, signal }) => {
      signal.throwIfAborted();
      expected = await seedRawOrphanPressure(databasePath, { ...localSeed, principalId });
      return expected;
    },
  });
  context = { ...context, ...restart };
  for (let boot = 1; boot <= 2; boot++) {
    await fixture.health();
    if (boot === 2) context = { ...context, ...(await context.restartApp()) };
    const state = await until(async () => {
      const value = await readRawOrphanState(database, localSeed.conversationId);
      if (value.run[0]?.status !== 'error') throw Error('RAW_ORPHAN_BOOT_NOT_TERMINAL');
      return value;
    }, context.signal);
    const journal = await visitJournal(database, localSeed.conversationId, createJournalOracle());
    assertRawOrphanRecovered(expected, state, journal);
    if (acpProviderWorkIdentity(fixture.events) !== beforeWork || fixture.acceptedSequence.length !== beforeAccepted) throw Error('RAW_ORPHAN_REDISPATCH');
    await context.page.evaluate((route) => {
      location.hash = route;
    }, `#/projects/${seed.projectId}/work?conversation=${localSeed.conversationId}`);
    await context.page.getByRole('textbox', { name: /^(Message|Mensagem)$/i }).waitFor({ state: 'visible', timeout: 30000 });
    await context.page.getByText('PRESSURE_ACP_PREFIXPRESSURE_ACP_FINAL', { exact: true }).last().waitFor({ state: 'visible', timeout: 30000 });
    const snapshot = await readTerminal(database, localSeed.conversationId),
      details = await verifyDetails(context, localSeed, snapshot),
      exports = await verifyExports(context, localSeed, snapshot, { expectedLifecycle: 'failed' });
    if (boot === 2 && JSON.stringify(state) !== JSON.stringify(phases[0].state)) throw Error('RAW_ORPHAN_SECOND_BOOT_CHANGED');
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await fixture.health();
    if (acpProviderWorkIdentity(fixture.events) !== beforeWork || fixture.acceptedSequence.length !== beforeAccepted)
      throw Error('RAW_ORPHAN_QUIESCENCE_REDISPATCH');
    phases.push({ boot, state, journal, details, exports });
  }
  const proof = {
    status: 'passed',
    lane: 'explicit-stopped-database-raw-prefix-fixture',
    literalSigkill: false,
    expected,
    boots: phases,
    providerDispatches: 0,
  };
  await writeFile(path.join(context.environment.paths.artifacts, 'raw-orphan-pressure.json'), JSON.stringify(proof, null, 2));
  return { context, proof };
}
