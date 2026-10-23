import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { seedQualitySmoke } from '../fixtures/datasets/seed-api.ts';
import { startModelFixture } from '../fixtures/model-http/index.ts';
import { messageText } from './quality-smoke.mjs';

export const QUEUED_CANCEL_TEXT = Object.freeze({
  a: 'HARNESS_QUEUED_CANCEL_A',
  b: 'HARNESS_QUEUED_CANCEL_B_NEVER_DISPATCH',
  prefix: 'QUEUED_CANCEL_A_DURABLE_PREFIX',
  final: '\nQUEUED_CANCEL_A_COMPLETED',
  barrier: 'queued-cancel-provider-held',
});
export function queuedCancellationModelScenario() {
  return {
    id: 'real-provider-queued-cancel',
    model: 'fixture-model',
    turns: [
      {
        id: 'held-a',
        expect: { model: 'fixture-model', stream: true, lastUserMessage: QUEUED_CANCEL_TEXT.a },
        chunks: [{ text: QUEUED_CANCEL_TEXT.prefix }, { barrier: QUEUED_CANCEL_TEXT.barrier }, { text: QUEUED_CANCEL_TEXT.final }],
      },
    ],
  };
}
async function eventually(operation, signal, timeoutMs = 20_000) {
  const deadline = performance.now() + timeoutMs;
  let last;
  while (performance.now() < deadline) {
    signal?.throwIfAborted();
    try {
      return await operation();
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw last ?? new Error('QUEUED_CANCEL_ORACLE_DEADLINE');
}

/** Scope is correlated through the actual root run OR conversation key, never a guessed opaque queue id. */
export async function assertQueuedCancellationDatabaseOracle(databasePath, { conversationA, conversationB, providerId, phase, requestB }) {
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  try {
    const runs = db
      .query('SELECT id,conversationId,status FROM conversation_generation_run_entity WHERE conversationId IN (?,?) ORDER BY rowid')
      .all(conversationA, conversationB);
    const a = runs.filter((run) => run.conversationId === conversationA),
      b = runs.filter((run) => run.conversationId === conversationB);
    if (a.length !== 1 || b.length !== 1) throw new Error('QUEUED_CANCEL_EXPECTED_TWO_ROOT_RUNS');
    const admissions = db
      .query(
        'SELECT a.requestId,a.teamId,a.providerId,a.state,r.id runId,r.conversationId FROM execution_admission_state a JOIN conversation_generation_run_entity r ON (a.teamId=r.id OR a.teamId=r.conversationId) WHERE r.conversationId IN (?,?)',
      )
      .all(conversationA, conversationB);
    const aa = admissions.filter((row) => row.runId === a[0].id),
      ab = admissions.filter((row) => row.runId === b[0].id);
    if (aa.length !== 1 || ab.length !== 1 || admissions.some((row) => row.providerId !== providerId))
      throw new Error('QUEUED_CANCEL_ADMISSION_SCOPE_MISMATCH');
    if (requestB && ab[0].requestId !== requestB) throw new Error('QUEUED_CANCEL_REQUEST_ID_CHANGED');
    const messages = db
      .query('SELECT id,conversationId,role,content,lifecycleStatus,generationRunId FROM message_entity WHERE conversationId IN (?,?) ORDER BY rowid')
      .all(conversationA, conversationB);
    const users = (id) => messages.filter((message) => message.conversationId === id && message.role === 'user');
    const assistants = (id) => messages.filter((message) => message.conversationId === id && message.role === 'assistant');
    if (
      users(conversationA).length !== 1 ||
      messageText(users(conversationA)[0]) !== QUEUED_CANCEL_TEXT.a ||
      users(conversationB).length !== 1 ||
      messageText(users(conversationB)[0]) !== QUEUED_CANCEL_TEXT.b
    )
      throw new Error('QUEUED_CANCEL_UI_INPUT_IDENTITY');
    if (users(conversationB)[0].generationRunId !== b[0].id) throw new Error('QUEUED_CANCEL_USER_RUN_IDENTITY');
    const callsB = db
      .query(
        'SELECT c.id,c.status,c.sentAt FROM execution_model_call_entity c JOIN execution_trace_entity t ON t.id=c.executionId WHERE t.generationRunId=? AND t.conversationId=?',
      )
      .all(b[0].id, conversationB);
    if (callsB.length !== 1 || callsB.some((call) => call.sentAt !== null)) throw new Error('QUEUED_CANCEL_B_PROVIDER_WAS_SENT');
    if (phase === 'queued') {
      if (!['pending', 'running'].includes(b[0].status) || ab[0].state !== 'queued' || assistants(conversationB).length)
        throw new Error('QUEUED_CANCEL_B_NOT_QUEUED');
    } else if (phase === 'cancelled' || phase === 'finished') {
      const cancelled = assistants(conversationB);
      if (
        b[0].status !== 'cancelled' ||
        ab[0].state !== 'cancelled' ||
        callsB[0].status !== 'cancelled' ||
        cancelled.length !== 1 ||
        cancelled[0].generationRunId !== b[0].id ||
        cancelled[0].lifecycleStatus !== 'cancelled'
      )
        throw new Error('QUEUED_CANCEL_B_OUTCOME_NOT_DURABLE');
      if (messageText(cancelled[0]).includes(QUEUED_CANCEL_TEXT.prefix) || messageText(cancelled[0]).includes(QUEUED_CANCEL_TEXT.final))
        throw new Error('QUEUED_CANCEL_CROSS_CONVERSATION_OUTPUT');
    } else throw new Error('QUEUED_CANCEL_PHASE_INVALID');
    if (phase === 'finished') {
      const completed = assistants(conversationA);
      if (
        a[0].status !== 'completed' ||
        aa[0].state !== 'suspended' ||
        completed.length !== 1 ||
        completed[0].generationRunId !== a[0].id ||
        completed[0].lifecycleStatus !== 'completed' ||
        messageText(completed[0]) !== QUEUED_CANCEL_TEXT.prefix + QUEUED_CANCEL_TEXT.final
      )
        throw new Error('QUEUED_CANCEL_A_NOT_COMPLETED');
    } else if (a[0].status !== 'running' || aa[0].state !== 'running' || assistants(conversationA).length)
      throw new Error('QUEUED_CANCEL_A_NOT_HOLDING_PROVIDER');
    return {
      runA: a[0].id,
      runB: b[0].id,
      requestA: aa[0].requestId,
      requestB: ab[0].requestId,
      teamKeyB: ab[0].teamId,
      correlation: ab[0].teamId === b[0].id ? 'generation-run' : 'conversation',
      phase,
      messages: messages.map(({ id, conversationId, role, lifecycleStatus, generationRunId }) => ({
        id,
        conversationId,
        role,
        lifecycleStatus,
        generationRunId,
      })),
      callsB,
    };
  } finally {
    db.close();
  }
}

/** Requires a separate app campaign configured with provider inference cap=1 before launch. */
export async function verifyQueuedCancellation({ page, client, environment, signal, mark = () => {} }, registerFixture) {
  const fixture = await startModelFixture({ scenario: queuedCancellationModelScenario() });
  registerFixture(fixture);
  const workspace = path.join(environment.paths.workspaces, 'queued-cancellation');
  await mkdir(workspace, { recursive: true });
  const seeded = await seedQualitySmoke({ client, workspace, modelFixture: fixture });
  const conversationA = seeded.http.conversationId;
  const second = await client.conversationRouter.createConversation.mutate({
    title: 'Queued cancellation B',
    kind: 'agent',
    surface: 'chat',
    targetId: seeded.http.agentId,
    projectId: seeded.projectId,
  });
  const conversationB = second.id;
  if (!conversationB || conversationB === conversationA) throw new Error('QUEUED_CANCEL_SECOND_CONVERSATION_INVALID');
  const submit = async (conversationId, prompt) => {
    await page.evaluate((route) => {
      location.hash = route;
    }, `#/projects/${seeded.projectId}/work?conversation=${conversationId}`);
    const composer = page.getByRole('textbox', { name: /^(Message|Mensagem)$/i });
    await composer.waitFor({ state: 'visible', timeout: 20_000 });
    await composer.fill(prompt);
    await page.getByRole('button', { name: /^(Send|Enviar)$/i }).click();
  };
  await submit(conversationA, QUEUED_CANCEL_TEXT.a);
  await fixture.waitForEvent((event) => event.type === 'barrier' && event.detail === QUEUED_CANCEL_TEXT.barrier, { timeoutMs: 20_000 });
  await page.getByText(QUEUED_CANCEL_TEXT.prefix, { exact: true }).last().waitFor({ state: 'visible', timeout: 20_000 });
  await submit(conversationB, QUEUED_CANCEL_TEXT.b);
  const databasePath = environment.env.LILKA_DATABASE_PATH;
  const identity = { conversationA, conversationB, providerId: seeded.providerId };
  const queued = await eventually(() => assertQueuedCancellationDatabaseOracle(databasePath, { ...identity, phase: 'queued' }), signal);
  if (fixture.events.filter((event) => event.type === 'accepted').length !== 1 || fixture.events.some((event) => event.type === 'unexpected'))
    throw new Error('QUEUED_CANCEL_B_DISPATCHED_BEFORE_CANCEL');
  mark('queued-cancel-b-durably-queued');
  const cancelled = await client.messageRouter.cancelConversationGeneration.mutate({ runId: queued.runB, conversationId: conversationB });
  if (cancelled.status !== 'cancelled' || cancelled.runId !== queued.runB) throw new Error('QUEUED_CANCEL_API_OUTCOME_MISMATCH');
  const beforeRelease = await eventually(
    () => assertQueuedCancellationDatabaseOracle(databasePath, { ...identity, phase: 'cancelled', requestB: queued.requestB }),
    signal,
  );
  fixture.releaseBarrier(QUEUED_CANCEL_TEXT.barrier);
  await fixture.waitForEvent((event) => event.turnId === 'held-a' && event.type === 'completed', { timeoutMs: 20_000 });
  const completed = await eventually(
    () => assertQueuedCancellationDatabaseOracle(databasePath, { ...identity, phase: 'finished', requestB: queued.requestB }),
    signal,
  );
  const quiescenceStarted = performance.now();
  while (performance.now() - quiescenceStarted < 1100) {
    signal?.throwIfAborted();
    if (fixture.events.some((event) => event.type === 'unexpected') || fixture.events.filter((event) => event.type === 'accepted').length !== 1)
      throw new Error('QUEUED_CANCEL_B_DISPATCHED_AFTER_CAPACITY_RELEASE');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const afterQuiet = await assertQueuedCancellationDatabaseOracle(databasePath, { ...identity, phase: 'finished', requestB: queued.requestB });
  if (JSON.stringify(afterQuiet.messages) !== JSON.stringify(completed.messages)) throw new Error('QUEUED_CANCEL_DURABLE_MESSAGES_CHANGED_DURING_QUIESCENCE');
  fixture.assertComplete();
  await page.evaluate((route) => {
    location.hash = route;
  }, `#/projects/${seeded.projectId}/work?conversation=${conversationA}`);
  await page
    .getByText(QUEUED_CANCEL_TEXT.prefix + QUEUED_CANCEL_TEXT.final, { exact: true })
    .last()
    .waitFor({ state: 'visible', timeout: 20_000 });
  mark('queued-cancel-no-dispatch-after-capacity-release');
  return {
    status: 'passed',
    conversationA,
    conversationB,
    queued,
    beforeRelease,
    completed: afterQuiet,
    quiescenceMs: Math.round(performance.now() - quiescenceStarted),
    providerCapRequired: 1,
    realUiSubmissions: 2,
    realBackendCancellation: true,
    independentSqliteOracle: true,
    acceptedHttpRequests: 1,
    cancelledBeforeProviderDispatch: true,
    realModels: false,
    realAcps: false,
  };
}
