import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createAcpFixtureEndpoint } from '../fixtures/acp/launch.mjs';
import { createCrashEffectFixture } from '../fixtures/crash-effect/index.mjs';
import { seedAcpOnly } from '../fixtures/datasets/seed-acp-only.ts';
import { seedQualitySmoke } from '../fixtures/datasets/seed-api.ts';
import { startModelFixture } from '../fixtures/model-http/index.ts';
import { crashAcpScenario } from './crash-acp.mjs';
import { messageText } from './quality-smoke.mjs';
export const CRASH_CASES = Object.freeze([
  { point: 1, lane: 'http', name: 'accepted-before-content', prefix: '', effect: 0 },
  { point: 2, lane: 'http', name: 'prefix-journal-committed', prefix: 'SC21_PREFIX_2', effect: 0 },
  { point: 3, lane: 'acp-owned-script', name: 'tool-intent-before-effect', prefix: 'SC21_PREFIX_3', effect: 0, toolMode: 'before-effect' },
  { point: 4, lane: 'acp-owned-script', name: 'effect-before-tool-ack', prefix: 'SC21_PREFIX_4', effect: 1, toolMode: 'after-effect' },
  { point: 5, lane: 'acp-owned-script', name: 'tool-result-before-model-answer', prefix: 'SC21_PREFIX_5', effect: 1, toolMode: 'complete' },
  { point: 6, lane: 'http', name: 'final-completed-before-ui-observation', prefix: 'SC21_FINAL_6', effect: 0 },
]);
export function crashModelScenario(definition) {
  if (![1, 2, 6].includes(definition.point)) throw Error('SC21_HTTP_LANE_CASE_REQUIRED');
  const prompt = `SC21_SYNTHETIC_CRASH_${definition.point}`,
    common = { model: 'fixture-model', stream: true, lastUserMessage: prompt };
  let chunks,
    expectedOutcome = 'completed';
  if (definition.point === 1) {
    chunks = [{ barrier: 'crash-point' }, { text: 'FORBIDDEN_UNCOMMITTED_TAIL' }];
    expectedOutcome = 'cancelled';
  } else if (definition.point === 2) {
    chunks = [{ text: definition.prefix }, { barrier: 'crash-point' }, { text: 'FORBIDDEN_UNCOMMITTED_TAIL' }];
    expectedOutcome = 'cancelled';
  } else chunks = [{ barrier: 'crash-point' }, { text: definition.prefix }];
  return { id: `SC21-${definition.name}`, turns: [{ id: 'initial', expect: common, chunks, expectedOutcome, finishReason: 'stop' }] };
}

async function until(operation, signal, timeout = 20000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    signal?.throwIfAborted();
    try {
      return await operation();
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw last ?? Error('SC21_ORACLE_DEADLINE');
}
export async function readCrashSnapshot(databasePath, conversationId) {
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  db.exec('BEGIN');
  try {
    const snapshot = {
      conversationId,
      runs: db
        .query('SELECT id,status,errorCode,canResend FROM conversation_generation_run_entity WHERE conversationId=? ORDER BY rowid LIMIT 3')
        .all(conversationId),
      messages: db
        .query('SELECT id,role,content,lifecycleStatus,generationRunId,streamParts FROM message_entity WHERE conversationId=? ORDER BY rowid LIMIT 5')
        .all(conversationId),
      modelCalls: db
        .query(
          `SELECT substr(c.id,1,65) id,substr(c.executionId,1,65) executionId,substr(c.idempotencyKey,1,513) idempotencyKey,substr(c.attemptId,1,65) attemptId,substr(c.phase,1,33) phase,c.backendAttempt,substr(c.preparedAt,1,65) preparedAt,substr(t.conversationId,1,65) conversationId,substr(t.generationRunId,1,65) generationRunId,substr(t.kind,1,33) traceKind FROM execution_model_call_entity c JOIN execution_trace_entity t ON t.id=c.executionId WHERE t.conversationId=? ORDER BY c.rowid LIMIT 65`,
        )
        .all(conversationId),
      batches: db
        .query(
          'SELECT b.id,b.executionId,b.modelCallId,b.partIndexStart,b.partIndexEnd,b.digest,b.body FROM response_part_batch_entity b JOIN execution_trace_entity t ON t.id=b.executionId WHERE t.conversationId=? ORDER BY b.rowid LIMIT 256',
        )
        .all(conversationId),
    };
    if (snapshot.modelCalls.length > 64) throw Error('SC21_MODEL_CALL_INVENTORY_BUDGET');
    return snapshot;
  } finally {
    try {
      db.exec('ROLLBACK');
    } finally {
      db.close();
    }
  }
}
export function crashJournal(snapshot) {
  const parts = [],
    identity = [];
  const next = new Map();
  for (const batch of snapshot.batches) {
    if (createHash('sha256').update(batch.body).digest('hex') !== batch.digest) throw Error('SC21_JOURNAL_DIGEST_MISMATCH');
    const rows = JSON.parse(batch.body);
    if (!Array.isArray(rows) || batch.partIndexStart !== (next.get(batch.modelCallId) ?? 0) || batch.partIndexEnd !== batch.partIndexStart + rows.length - 1)
      throw Error('SC21_JOURNAL_RANGE_MISMATCH');
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].partIndex !== batch.partIndexStart + i) throw Error('SC21_JOURNAL_PART_IDENTITY');
      parts.push(rows[i]);
    }
    next.set(batch.modelCallId, batch.partIndexEnd + 1);
    identity.push({
      id: batch.id,
      digest: batch.digest,
      executionId: batch.executionId,
      modelCallId: batch.modelCallId,
      partIndexStart: batch.partIndexStart,
      partIndexEnd: batch.partIndexEnd,
    });
  }
  const text = parts
    .filter((part) => ['text', 'text-delta'].includes(part.type))
    .map((part) => part.payload.text ?? part.payload.textDelta ?? part.payload.delta ?? '')
    .join('');
  return { parts, identity, text };
}
export function assertCrashToolBoundary(parts, definition) {
  const id = `crash-shell-call-${definition.point}`,
    expectedInput = { fixture: 'owned-private-effect', mode: definition.toolMode };
  const tools = parts.filter((part) => ['tool-call', 'tool-result', 'tool-error'].includes(part.type));
  let snapshots = 0,
    acks = 0;
  for (const part of tools) {
    const payload = part.payload;
    if (payload.toolCallId !== id) throw Error('SC21_TOOL_UNKNOWN_LOGICAL_ID');
    if (part.type === 'tool-error') throw Error('SC21_TOOL_UNEXPECTED_ERROR');
    if (part.type === 'tool-call') {
      if (acks) throw Error('SC21_TOOL_INTENT_AFTER_ACK');
      if (!snapshots && (payload.toolName !== 'owned_fixture_effect' || payload.acpKind !== 'execute')) throw Error('SC21_TOOL_INITIAL_IDENTITY');
      if (
        JSON.stringify(payload.input) !== JSON.stringify(expectedInput) ||
        !['owned_fixture_effect', id].includes(payload.toolName) ||
        !['execute', 'other'].includes(payload.acpKind)
      )
        throw Error('SC21_TOOL_SNAPSHOT_INCOMPATIBLE');
      snapshots++;
    } else {
      if (!snapshots) throw Error('SC21_TOOL_ACK_BEFORE_INTENT');
      if (++acks !== 1 || payload.output !== 'CRASH_FIXTURE_EFFECT_ACK_1' || !['owned_fixture_effect', id].includes(payload.toolName))
        throw Error('SC21_TOOL_ACK_INVALID');
    }
  }
  if (!snapshots || acks !== (definition.point === 5 ? 1 : 0)) throw Error(`SC21_TOOL_INTENT_OR_ACK_COUNTS:${snapshots}:${acks}`);
  return { toolIntentCount: 1, toolIntentSnapshotCount: snapshots, toolResultCount: acks };
}
export function crashSnapshotDiagnostic(snapshot) {
  const hash = (value) => createHash('sha256').update(value).digest('hex');
  const diagnostic = {
    conversationId: snapshot.conversationId,
    modelCalls: snapshot.modelCalls,
    runs: snapshot.runs,
    messages: snapshot.messages.map((row) => ({
      id: row.id,
      role: row.role,
      generationRunId: row.generationRunId,
      lifecycleStatus: row.lifecycleStatus,
      bytes: Buffer.byteLength(messageText(row)),
      sha256: hash(messageText(row)),
    })),
    batches: snapshot.batches.map((row) => ({
      id: row.id,
      executionId: row.executionId,
      modelCallId: row.modelCallId,
      partIndexStart: row.partIndexStart,
      partIndexEnd: row.partIndexEnd,
      digest: row.digest,
      actualDigest: hash(row.body),
    })),
  };
  try {
    const journal = crashJournal(snapshot);
    diagnostic.tools = journal.parts
      .filter((part) => ['tool-call', 'tool-result', 'tool-error'].includes(part.type))
      .slice(0, 32)
      .map((part) => ({
        type: part.type,
        partIndex: part.partIndex,
        id: part.payload.toolCallId,
        name: part.payload.toolName,
        kind: part.payload.acpKind,
        inputSha256: hash(JSON.stringify(part.payload.input) ?? ''),
        outputSha256: hash(JSON.stringify(part.payload.output) ?? ''),
      }));
    diagnostic.toolCounts = {
      snapshots: diagnostic.tools.filter((part) => part.type === 'tool-call').length,
      acks: diagnostic.tools.filter((part) => part.type === 'tool-result').length,
    };
    diagnostic.parts = journal.parts.slice(0, 256).map((part) => ({
      partIndex: part.partIndex,
      type: part.type,
      eventType: part.payload.eventType,
      journalSource: part.payload.journalSource,
      textBytes: Buffer.byteLength(String(part.payload.text ?? part.payload.textDelta ?? part.payload.delta ?? '')),
      textSha256: hash(String(part.payload.text ?? part.payload.textDelta ?? part.payload.delta ?? '')),
    }));
  } catch (error) {
    diagnostic.journalFailure = error.message;
  }
  return diagnostic;
}
function crashCallAnchors(snapshot) {
  const calls = snapshot.modelCalls;
  if (typeof snapshot.conversationId !== 'string' || !Array.isArray(calls) || !calls.length || calls.length > 64)
    throw Error('SC21_DURABLE_MODEL_CALL_ANCHOR_MISSING');
  const anchors = new Map();
  for (const call of calls) {
    const valid = (value, limit) => typeof value === 'string' && value.length > 0 && Buffer.byteLength(value) <= limit;
    if (
      !['id', 'executionId', 'preparedAt', 'conversationId', 'generationRunId'].every((key) => valid(call[key], 64)) ||
      !valid(call.idempotencyKey, 512) ||
      (call.attemptId !== null && !valid(call.attemptId, 64)) ||
      !valid(call.phase, 32) ||
      !Number.isSafeInteger(call.backendAttempt) ||
      call.backendAttempt < 1 ||
      call.traceKind !== 'conversation' ||
      call.conversationId !== snapshot.conversationId ||
      call.generationRunId !== snapshot.runs[0].id ||
      anchors.has(call.id)
    )
      throw Error('SC21_MODEL_CALL_OWNER_OR_IDENTITY_INVALID');
    anchors.set(call.id, call);
  }
  for (const batch of snapshot.batches)
    if (!anchors.has(batch.modelCallId) || anchors.get(batch.modelCallId).executionId !== batch.executionId) throw Error('SC21_UNANCHORED_JOURNAL_TAIL');
  return anchors;
}
export function assertCrashRecovery({ definition, before, after, expectedRequests, events, effectCount, acpAcceptedSequence, acpOracleErrors }) {
  if (before.runs.length !== 1 || after.runs.length !== 1 || before.runs[0].id !== after.runs[0].id) throw Error('SC21_RUN_REDISPATCH_OR_IDENTITY');
  const priorCalls = crashCallAnchors(before),
    afterCalls = crashCallAnchors(after);
  if (
    before.conversationId !== after.conversationId ||
    priorCalls.size !== afterCalls.size ||
    [...priorCalls].some(([id, value]) => JSON.stringify(value) !== JSON.stringify(afterCalls.get(id)))
  )
    throw Error('SC21_MODEL_CALL_IDENTITY_CHANGED_OR_REDISPATCHED');
  const run = after.runs[0],
    journal = crashJournal(after),
    prior = crashJournal(before);
  if (journal.text !== definition.prefix) throw Error('SC21_CANONICAL_PREFIX_OR_JOURNAL_CHANGED');
  if (definition.point === 6) {
    if (JSON.stringify(journal.identity) !== JSON.stringify(prior.identity)) throw Error('SC21_CANONICAL_PREFIX_OR_JOURNAL_CHANGED');
  } else {
    // SQLite can commit already-produced metadata between our snapshot and SIGKILL.
    // Every previously observed batch stays immutable; only anchored streams may append.
    if (journal.identity.length < prior.identity.length || JSON.stringify(journal.identity.slice(0, prior.identity.length)) !== JSON.stringify(prior.identity))
      throw Error('SC21_CANONICAL_PREFIX_OR_JOURNAL_CHANGED');
    // A prepared/sent call is durable before its first response batch. In point1
    // the first metadata batch may commit after the snapshot but before SIGKILL.
    const anchored = new Set(priorCalls.keys());
    if (journal.identity.slice(prior.identity.length).some((batch) => !anchored.has(batch.modelCallId))) throw Error('SC21_UNANCHORED_JOURNAL_TAIL');
    const allowedTail = new Set(['stream-event', 'finish-step', 'finish', 'context-usage', ...(definition.toolMode ? ['tool-call', 'tool-result'] : [])]);
    if (journal.parts.slice(prior.parts.length).some((part) => !allowedTail.has(part.type))) throw Error('SC21_UNEXPECTED_JOURNAL_TAIL_KIND');
  }
  if (!definition.toolMode && journal.parts.some((part) => ['tool-call', 'tool-result', 'tool-error'].includes(part.type)))
    throw Error('SC21_UNEXPECTED_TOOL_PART');
  if (after.messages.filter((row) => row.role === 'user').length !== 1 || after.messages.some((row) => messageText(row).includes('FORBIDDEN_UNCOMMITTED_TAIL')))
    throw Error('SC21_MESSAGES_OR_FORBIDDEN_TAIL');
  const assistants = after.messages.filter((row) => row.role === 'assistant');
  if (definition.point === 6) {
    if (
      run.status !== 'completed' ||
      assistants.length !== 1 ||
      assistants[0].lifecycleStatus !== 'completed' ||
      messageText(assistants[0]) !== definition.prefix
    )
      throw Error('SC21_FINAL_COMPLETION_REGRESSED');
    const original = before.messages.find((row) => row.role === 'assistant');
    if (original?.id !== assistants[0].id) throw Error('SC21_FINAL_MESSAGE_IDENTITY_CHANGED');
  } else {
    if (run.status !== 'error' || run.errorCode !== 'runtime_restart' || !run.canResend) throw Error('SC21_INTERRUPTION_NOT_EXPLICIT');
    if (journal.parts.length) {
      if (assistants.length !== 1 || assistants[0].lifecycleStatus !== 'failed' || messageText(assistants[0]) !== definition.prefix)
        throw Error('SC21_FAILED_PREFIX_NOT_CANONICAL');
    } else if (assistants.length) throw Error('SC21_EMPTY_PREFIX_INVENTED_ASSISTANT');
  }
  if (effectCount !== definition.effect) throw Error(`SC21_EFFECT_COUNT:${effectCount}:${definition.effect}`);
  if (
    definition.lane !== 'acp-owned-script' &&
    (events.some((event) => event.type === 'unexpected') || events.filter((event) => event.type === 'accepted').length !== expectedRequests)
  )
    throw Error('SC21_HIDDEN_HTTP_REDISPATCH');
  if (
    definition.lane === 'acp-owned-script' &&
    (!Array.isArray(acpAcceptedSequence) ||
      acpAcceptedSequence.length !== 1 ||
      acpAcceptedSequence[0].turnIndex !== 0 ||
      !Array.isArray(acpOracleErrors) ||
      acpOracleErrors.length ||
      events.filter((event) => event.type === 'request' && event.method === 'session/prompt').length !== 1 ||
      events.some((event) => event.type === 'protocol-error' || event.type === 'control-error'))
  )
    throw Error('SC21_ACP_REDISPATCH_OR_PROTOCOL_ERROR');
  const toolBoundary = definition.toolMode
    ? assertCrashToolBoundary(journal.parts, definition)
    : { toolIntentCount: 0, toolIntentSnapshotCount: 0, toolResultCount: 0 };
  return {
    runId: run.id,
    status: run.status,
    errorCode: run.errorCode ?? null,
    messageId: assistants[0]?.id ?? null,
    journalIdentity: journal.identity,
    effectCount,
    ...toolBoundary,
    effectOutcome:
      definition.point === 4
        ? 'uncertain-no-durable-tool-ack'
        : definition.point === 3
          ? 'interrupted-before-fixture-effect'
          : definition.point === 5
            ? 'durable-tool-ack-before-interruption'
            : 'no-tool-effect',
    reexecutions: 0,
  };
}

/** Six literal owned-process SIGKILL restarts, never journal mutation or private dispatcher interception. */
export async function verifyCrashMatrix(context, registerFixture) {
  let { page, client } = context;
  const { environment, signal, restartApp, mark = () => {} } = context;
  if (typeof restartApp !== 'function' || typeof registerFixture !== 'function') throw Error('SC21_RESTART_AND_FIXTURE_OWNERSHIP_REQUIRED');
  const databasePath = environment.env.LILKA_DATABASE_PATH;
  if (!databasePath) throw Error('SC21_SQLITE_FILE_REQUIRED');
  const report = {
    scenario: 'SC21',
    status: 'running',
    expectedRestarts: 6,
    completedRestarts: 0,
    cases: [],
    coverage: {
      realUi: true,
      realHttp: true,
      realRunShell: false,
      realAcpOwnedEffect: true,
      nativePtyNestedSandboxGate: 'pending-external-compatible-runner',
      literalOwnedSigkill: true,
      fixturesOnly: true,
      journalMutation: false,
      privateDispatcher: false,
    },
  };
  const save = () => writeFile(path.join(environment.paths.artifacts, 'crash-matrix.json'), JSON.stringify(report, null, 2));
  await save();
  try {
    for (const original of CRASH_CASES) {
      signal?.throwIfAborted();
      const workspace = path.join(environment.paths.workspaces, `crash-point-${original.point}`);
      await mkdir(workspace, { recursive: true });
      const definition = { ...original, workspace };
      const effect = definition.toolMode
        ? await createCrashEffectFixture({ directory: path.join(workspace, 'synthetic-effect'), mode: definition.toolMode })
        : null;
      if (effect) registerFixture(effect);
      const isAcp = definition.lane === 'acp-owned-script';
      let fixture, seeded;
      if (isAcp) {
        const directory = path.join(workspace, 'acp-endpoint');
        await mkdir(directory, { recursive: true });
        fixture = await createAcpFixtureEndpoint({
          scenario: await crashAcpScenario(definition, effect, environment.root),
          directory,
          ownershipMode: 'external-supervisor',
          externalOwnership: { environment, isolation: context.isolation },
        });
        registerFixture({ close: () => fixture.stop(), events: fixture.events });
        seeded = await seedAcpOnly({ client, workspace, acpFixture: fixture });
      } else {
        fixture = await startModelFixture({ scenario: crashModelScenario(definition) });
        registerFixture(fixture);
        seeded = await seedQualitySmoke({ client, workspace, modelFixture: fixture });
      }
      const conversationId = (isAcp ? seeded.acp : seeded.http).conversationId,
        route = `#/projects/${seeded.projectId}/work?conversation=${conversationId}`;
      await page.evaluate((route) => {
        location.hash = route;
      }, route);
      const composer = page.getByRole('textbox', { name: /^(Message|Mensagem)$/i });
      await composer.waitFor({ state: 'visible', timeout: 20000 });
      await composer.fill(`SC21_SYNTHETIC_CRASH_${definition.point}`);
      await page.getByRole('button', { name: /^(Send|Enviar)$/i }).click();
      if ([1, 2, 6].includes(definition.point))
        await fixture.waitForEvent((event) => event.type === 'barrier' && event.detail === 'crash-point', { timeoutMs: 20000 });
      else if (definition.point === 5)
        await until(async () => {
          if (!effect.events.some((event) => event.stage === 'ownership-ready')) throw Error('SC21_EFFECT_OWNERSHIP_HANDSHAKE_PENDING');
          if ((await effect.count()) !== 0) throw Error('SC21_EFFECT_BEFORE_OWNERSHIP');
          return true;
        }, signal);
      else
        await until(async () => {
          if (!effect.events.some((event) => event.stage === definition.toolMode)) throw Error('SC21_TOOL_SCRIPT_STAGE_PENDING');
          if ((await effect.count()) !== definition.effect) throw Error('SC21_EFFECT_STAGE_COUNTER');
          return true;
        }, signal);
      let ownershipObserved;
      if (effect) {
        const pid = effect.events.find((event) => event.stage === 'started')?.pid;
        if (!pid || typeof context.observeResources !== 'function') throw Error('SC21_CHILD_OWNERSHIP_OBSERVER_REQUIRED');
        await until(async () => {
          const observation = await context.observeResources();
          const owned = observation.processes?.find((row) => row.pid === pid);
          if (!owned) throw Error('SC21_EFFECT_CHILD_NOT_OBSERVED_OWNED');
          ownershipObserved = {
            pid: owned.pid,
            ppid: owned.ppid,
            startTime: owned.startTime,
            stage: definition.point === 5 ? 'ownership-ready' : definition.toolMode,
            beforeRelease: definition.point === 5,
          };
          return true;
        }, signal);
      }
      if (definition.point === 5) {
        effect.release();
        await fixture.waitForEvent((event) => event.type === 'barrier' && event.name === 'crash-point', 20000);
        if ((await effect.count()) !== 1) throw Error('SC21_EFFECT_ACK_WITHOUT_COUNTER');
      }
      if (definition.point === 6) {
        await page.goto('about:blank');
        fixture.releaseBarrier('crash-point');
      }
      const before = await until(async () => {
        const state = await readCrashSnapshot(databasePath, conversationId);
        if (state.runs.length !== 1) throw Error('SC21_RUN_NOT_DURABLE');
        const journal = crashJournal(state);
        if (journal.text !== definition.prefix) throw Error('SC21_PREFIX_NOT_COMMITTED');
        if (effect) {
          const call = journal.parts.find((part) => part.type === 'tool-call' && part.payload.toolCallId === `crash-shell-call-${definition.point}`);
          if (!call) throw Error('SC21_TOOL_INTENT_NOT_COMMITTED');
          if (definition.point === 5 && !journal.parts.some((part) => part.type === 'tool-result' && part.payload.toolCallId === call.payload.toolCallId))
            throw Error('SC21_TOOL_RESULT_NOT_COMMITTED');
        }
        if (definition.point === 6 && state.runs[0].status !== 'completed') throw Error('SC21_FINAL_NOT_DURABLE');
        return state;
      }, signal);
      report.attemptDiagnostics = { point: definition.point, before: crashSnapshotDiagnostic(before) };
      await save();
      const expectedRequests = 1;
      mark(`crash-matrix-point-${definition.point}-${definition.name}-sigkill`);
      ({ page, client } = await restartApp({ termination: 'kill-owned' }));
      report.completedRestarts++;
      // No held script is released: tool children must die with their owned app tree.
      await page.evaluate((route) => {
        location.hash = route;
      }, route);
      if (definition.point !== 6)
        await until(async () => {
          const run = await client.messageRouter.queryLatestConversationGeneration.query({ conversationId });
          if (run?.runId !== before.runs[0].id || run.status !== 'error' || run.errorCode !== 'runtime_restart') throw Error('SC21_RECOVERY_PENDING');
          return run;
        }, signal);
      for (let tick = 0; tick < 15; tick++) {
        signal?.throwIfAborted();
        await new Promise((resolve) => setTimeout(resolve, 100));
        if (
          (!isAcp &&
            (fixture.events.some((event) => event.type === 'unexpected') ||
              fixture.events.filter((event) => event.type === 'accepted').length !== expectedRequests)) ||
          (isAcp &&
            (fixture.acceptedSequence.length !== 1 ||
              fixture.oracleErrors.length ||
              fixture.events.filter((event) => event.type === 'request' && event.method === 'session/prompt').length !== 1)) ||
          (effect && (await effect.count()) !== definition.effect)
        )
          throw Error('SC21_REDISPATCH_DURING_QUIESCENCE');
      }
      const after = await readCrashSnapshot(databasePath, conversationId);
      report.attemptDiagnostics.after = crashSnapshotDiagnostic(after);
      await save();
      const result = assertCrashRecovery({
        definition,
        before,
        after,
        expectedRequests,
        events: fixture.events,
        effectCount: effect ? await effect.count() : 0,
        acpAcceptedSequence: fixture.acceptedSequence,
        acpOracleErrors: fixture.oracleErrors,
      });
      if (effect && effect.events.filter((event) => event.stage === 'started').length !== 1) throw Error('SC21_TOOL_PROCESS_REEXECUTED');
      if (isAcp) fixture.assertScriptComplete();
      else fixture.assertComplete();
      report.cases.push({
        ownershipObserved,
        lane: isAcp ? 'acp-owned-script' : 'http',
        acpAcceptedSequence: isAcp ? fixture.acceptedSequence : undefined,
        point: definition.point,
        name: definition.name,
        conversationId,
        uiAcknowledgement: definition.point === 6 ? 'unobserved-about-blank-before-release' : 'normal-observer',
        ...result,
        fixtureEvents: fixture.events,
        effectStages: effect?.events ?? [],
      });
      await save();
      if (isAcp) await fixture.stop();
      else await fixture.close();
      await effect?.close();
    }
    if (report.completedRestarts !== 6 || report.cases.length !== 6) throw Error('SC21_CRASH_POINTS_MISSING');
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
