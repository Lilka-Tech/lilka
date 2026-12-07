import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import {
  assertCrashRecovery,
  assertCrashToolBoundary,
  CRASH_CASES,
  crashJournal,
  crashModelScenario,
  crashSnapshotDiagnostic,
  readCrashSnapshot,
} from './crash-matrix.mjs';

function state(prefix: string, completed = false) {
  const body = JSON.stringify(prefix ? [{ partIndex: 0, type: 'text-delta', payload: { text: prefix } }] : []);
  return {
    conversationId: 'conversation',
    modelCalls: [
      {
        id: 'call',
        executionId: 'trace',
        idempotencyKey: 'conversation:conversation:run:run:backend:1',
        attemptId: null,
        phase: 'initial',
        backendAttempt: 1,
        preparedAt: '2026-10-22 00:00:00',
        conversationId: 'conversation',
        generationRunId: 'run',
        traceKind: 'conversation',
      },
    ],
    runs: [{ id: 'run', status: completed ? 'completed' : 'running', errorCode: null, canResend: 0 }],
    messages: [
      { id: 'user', role: 'user', content: 'prompt' },
      ...(completed ? [{ id: 'answer', role: 'assistant', content: prefix, lifecycleStatus: 'completed', generationRunId: 'run' }] : []),
    ],
    batches: prefix
      ? [
          {
            id: 'batch',
            executionId: 'trace',
            modelCallId: 'call',
            partIndexStart: 0,
            partIndexEnd: 0,
            digest: createHash('sha256').update(body).digest('hex'),
            body,
          },
        ]
      : [],
  };
}
test('SC21 golden matrix explicitly separates HTTP boundaries from ACP owned-effect boundaries', () => {
  expect(CRASH_CASES.map((row) => row.point)).toEqual([1, 2, 3, 4, 5, 6]);
  expect(CRASH_CASES.filter((row) => row.lane === 'http').map((row) => row.point)).toEqual([1, 2, 6]);
  expect(CRASH_CASES.filter((row) => row.lane === 'acp-owned-script').map((row) => row.point)).toEqual([3, 4, 5]);
  for (const row of CRASH_CASES) {
    if (row.lane === 'http') expect(crashModelScenario(row).turns).toHaveLength(1);
    else expect(() => crashModelScenario(row)).toThrow('HTTP_LANE');
  }
});
test('SC21 prefix and terminal oracle rejects changed digest, hidden redispatch and duplicate side effects', () => {
  const definition = CRASH_CASES[1],
    before = state(definition.prefix),
    after = state(definition.prefix);
  after.runs[0] = { id: 'run', status: 'error', errorCode: 'runtime_restart', canResend: 1 };
  after.messages.push({ id: 'recovered', role: 'assistant', content: definition.prefix, lifecycleStatus: 'failed', generationRunId: 'run' });
  const input = { definition, before, after, expectedRequests: 1, events: [{ type: 'accepted' }], effectCount: 0 };
  expect(assertCrashRecovery(input)).toMatchObject({ status: 'error', effectCount: 0, reexecutions: 0 });
  expect(() => assertCrashRecovery({ ...input, effectCount: 1 })).toThrow('EFFECT_COUNT');
  expect(() => assertCrashRecovery({ ...input, events: [{ type: 'accepted' }, { type: 'unexpected' }] })).toThrow('HIDDEN_HTTP');
  const corrupt = structuredClone(after);
  corrupt.batches[0].digest = 'bad';
  expect(() => crashJournal(corrupt)).toThrow('DIGEST');
  const moved = structuredClone(after);
  moved.batches[0].id = 'different';
  expect(() => assertCrashRecovery({ ...input, after: moved })).toThrow('JOURNAL_CHANGED');
  const final = state(CRASH_CASES[5].prefix, true);
  expect(
    assertCrashRecovery({ definition: CRASH_CASES[5], before: final, after: final, events: [{ type: 'accepted' }], expectedRequests: 1, effectCount: 0 }),
  ).toMatchObject({ messageId: 'answer', status: 'completed' });
});
test('SC21 ACP recovery oracle rejects global re-admission and second prompt independently of HTTP fixtures', () => {
  const definition = CRASH_CASES[2],
    before = state(definition.prefix),
    after = state(definition.prefix);
  for (const snapshot of [before, after]) {
    const parts = JSON.parse(snapshot.batches[0].body);
    parts.push({
      partIndex: 1,
      type: 'tool-call',
      payload: {
        toolCallId: 'crash-shell-call-3',
        toolName: 'owned_fixture_effect',
        acpKind: 'execute',
        input: { fixture: 'owned-private-effect', mode: 'before-effect' },
      },
    });
    snapshot.batches[0].body = JSON.stringify(parts);
    snapshot.batches[0].partIndexEnd = 1;
    snapshot.batches[0].digest = createHash('sha256').update(snapshot.batches[0].body).digest('hex');
  }
  after.runs[0] = { id: 'run', status: 'error', errorCode: 'runtime_restart', canResend: 1 };
  after.messages.push({ id: 'recovered', role: 'assistant', content: definition.prefix, lifecycleStatus: 'failed', generationRunId: 'run' });
  const input = {
    definition,
    before,
    after,
    expectedRequests: 1,
    effectCount: 0,
    events: [{ type: 'request', method: 'session/prompt' }],
    acpAcceptedSequence: [{ turnIndex: 0 }],
    acpOracleErrors: [],
  };
  expect(assertCrashRecovery(input)).toMatchObject({ toolIntentCount: 1, toolResultCount: 0, reexecutions: 0 });
  expect(() => assertCrashRecovery({ ...input, events: [...input.events, ...input.events] })).toThrow('ACP_REDISPATCH');
  expect(() => assertCrashRecovery({ ...input, acpAcceptedSequence: [{ turnIndex: 0 }, { turnIndex: 0 }] })).toThrow('ACP_REDISPATCH');
  expect(() => assertCrashRecovery({ ...input, acpOracleErrors: [{ type: 'duplicate' }] })).toThrow('ACP_REDISPATCH');
});

test('SC21 actual ACP mapper upsert is one logical intent with exact correlated ACK; incompatible snapshots fail', async () => {
  const { AcpSessionUpdateMapper } = await import('@/server/lilka/messages/outbound/adapters/acp-session-update.mapper');
  const definition = CRASH_CASES[4],
    id = 'crash-shell-call-5',
    mapper = new AcpSessionUpdateMapper((v) => String(v));
  const payloads = [
    ...mapper.map({
      sessionUpdate: 'tool_call',
      toolCallId: id,
      title: 'owned_fixture_effect',
      kind: 'execute',
      status: 'in_progress',
      rawInput: { fixture: 'owned-private-effect', mode: 'complete' },
    }),
    ...mapper.map({
      sessionUpdate: 'tool_call_update',
      toolCallId: id,
      title: 'owned_fixture_effect',
      kind: 'execute',
      status: 'completed',
      rawOutput: 'CRASH_FIXTURE_EFFECT_ACK_1',
    }),
  ];
  const parts = payloads.map((payload, index) => ({ type: payload.type, partIndex: index, payload }));
  expect(assertCrashToolBoundary(parts, definition)).toEqual({ toolIntentCount: 1, toolIntentSnapshotCount: 2, toolResultCount: 1 });
  const refined = structuredClone(parts);
  refined[1].payload.toolName = id;
  refined[1].payload.acpKind = 'other';
  expect(assertCrashToolBoundary(refined, definition).toolIntentCount).toBe(1);
  const bad = [
    (p: any[]) => (p[1].payload.toolCallId = 'unknown'),
    (p: any[]) => p.push(p[2]),
    (p: any[]) => (p[1].payload.input = { fixture: 'different' }),
    (p: any[]) => p.unshift(p.pop()),
    (p: any[]) => (p[1].payload.acpKind = 'delete'),
  ];
  for (const mutate of bad) {
    const value = structuredClone(parts);
    mutate(value);
    expect(() => assertCrashToolBoundary(value, definition)).toThrow();
  }
  const snapshot = state('prefix');
  snapshot.batches[0].digest = 'invalid';
  expect(crashSnapshotDiagnostic(snapshot).journalFailure).toContain('DIGEST');
  expect(crashSnapshotDiagnostic(snapshot).messages).toHaveLength(1);
});

test('SC21 snapshot-to-kill metadata append is allowed only with immutable anchored prefix; completed boundary stays exact', () => {
  const definition = CRASH_CASES[0];
  const batch = (id: string, start: number, type: string, payload: any, modelCallId = 'call') => {
    const body = JSON.stringify([{ partIndex: start, type, payload }]);
    return { id, executionId: 'trace', modelCallId, partIndexStart: start, partIndexEnd: start, digest: createHash('sha256').update(body).digest('hex'), body };
  };
  const before = state('');
  before.batches = [batch('initial', 0, 'stream-event', { eventType: 'start' })];
  const after = structuredClone(before);
  after.batches.push(batch('late', 1, 'stream-event', { eventType: 'start-step' }));
  after.runs[0] = { id: 'run', status: 'error', errorCode: 'runtime_restart', canResend: 1 };
  after.messages.push({ id: 'failed', role: 'assistant', content: '', lifecycleStatus: 'failed', generationRunId: 'run' });
  const input = { definition, before, after, expectedRequests: 1, events: [{ type: 'accepted' }], effectCount: 0 };
  expect(assertCrashRecovery(input).journalIdentity).toHaveLength(2);
  const cases = [
    (v: any) => (v.batches[0].id = 'rewrite'),
    (v: any) => v.batches.shift(),
    (v: any) => (v.batches[1] = batch('late', 0, 'stream-event', {}, 'new-model')),
    (v: any) => (v.batches[1] = batch('late', 2, 'stream-event', {})),
    (v: any) => (v.batches[1] = batch('late', 1, 'text-delta', { text: 'unexpected' })),
    (v: any) => (v.batches[1] = batch('late', 1, 'tool-call', { toolCallId: 'foreign' })),
    (v: any) => (v.batches[1] = batch('late', 1, 'reasoning-delta', { text: 'hidden' })),
    (v: any) => (v.runs[0].id = 'new-run'),
  ];
  for (const mutate of cases) {
    const value = structuredClone(after);
    mutate(value);
    expect(() => assertCrashRecovery({ ...input, after: value })).toThrow();
  }
  const completed = state(CRASH_CASES[5].prefix, true),
    extended = structuredClone(completed);
  extended.batches.push(batch('late', 1, 'stream-event', {}));
  expect(() =>
    assertCrashRecovery({
      definition: CRASH_CASES[5],
      before: completed,
      after: extended,
      expectedRequests: 1,
      events: [{ type: 'accepted' }],
      effectCount: 0,
    }),
  ).toThrow('JOURNAL_CHANGED');
  expect(crashSnapshotDiagnostic(after).parts.map((p: any) => p.eventType)).toEqual(['start', 'start-step']);
});

test('SC21 real readonly SQLite snapshot anchors a durable call even before its first batch; foreign or replaced calls fail', async () => {
  const { Database } = await import('bun:sqlite');
  const { mkdtemp, rm } = await import('node:fs/promises');
  const path = await import('node:path');
  if (!process.env.LILKA_DATA_DIR) throw Error('PRIVATE_H01_REQUIRED');
  const root = await mkdtemp(path.join(process.env.LILKA_DATA_DIR, 'sc21-anchor-')),
    file = path.join(root, 'crash.sqlite'),
    writer = new Database(file);
  try {
    writer.exec(
      `PRAGMA journal_mode=WAL;CREATE TABLE conversation_generation_run_entity(id TEXT,conversationId TEXT,status TEXT,errorCode TEXT,canResend INTEGER);CREATE TABLE message_entity(id TEXT,conversationId TEXT,role TEXT,content TEXT,lifecycleStatus TEXT,generationRunId TEXT,streamParts TEXT);CREATE TABLE execution_trace_entity(id TEXT,conversationId TEXT,generationRunId TEXT,kind TEXT);CREATE TABLE execution_model_call_entity(id TEXT,executionId TEXT,idempotencyKey TEXT,attemptId TEXT,phase TEXT,backendAttempt INTEGER,preparedAt TEXT);CREATE TABLE response_part_batch_entity(id TEXT,executionId TEXT,modelCallId TEXT,partIndexStart INTEGER,partIndexEnd INTEGER,digest TEXT,body TEXT);`,
    );
    writer.query('INSERT INTO conversation_generation_run_entity VALUES(?,?,?,?,?)').run('run', 'conversation', 'running', null, 0);
    writer.query('INSERT INTO message_entity VALUES(?,?,?,?,?,?,?)').run('user', 'conversation', 'user', 'prompt', 'completed', 'run', null);
    writer.query('INSERT INTO execution_trace_entity VALUES(?,?,?,?)').run('trace', 'conversation', 'run', 'conversation');
    writer
      .query('INSERT INTO execution_model_call_entity VALUES(?,?,?,?,?,?,?)')
      .run('call', 'trace', 'conversation:conversation:run:run:backend:1', null, 'initial', 1, '2026-10-22 00:00:00');
    const before = await readCrashSnapshot(file, 'conversation');
    expect(before.batches).toEqual([]);
    expect(before.modelCalls).toHaveLength(1);
    const body = JSON.stringify([
      { partIndex: 0, type: 'stream-event', payload: { eventType: 'start', journalSource: { streamKey: 'call', sourceStart: 0, sourceEnd: 1 } } },
      { partIndex: 1, type: 'stream-event', payload: { eventType: 'start-step', journalSource: { streamKey: 'call', sourceStart: 1, sourceEnd: 2 } } },
    ]);
    writer
      .query('INSERT INTO response_part_batch_entity VALUES(?,?,?,?,?,?,?)')
      .run('late', 'trace', 'call', 0, 1, createHash('sha256').update(body).digest('hex'), body);
    writer.query("UPDATE conversation_generation_run_entity SET status='error',errorCode='runtime_restart',canResend=1").run();
    writer.query('INSERT INTO message_entity VALUES(?,?,?,?,?,?,?)').run('failed', 'conversation', 'assistant', '', 'failed', 'run', body);
    const after = await readCrashSnapshot(file, 'conversation'),
      input = { definition: CRASH_CASES[0], before, after, expectedRequests: 1, events: [{ type: 'accepted' }], effectCount: 0 };
    expect(assertCrashRecovery(input).journalIdentity).toHaveLength(1);
    for (const mutation of [
      (v: any) => (v.modelCalls = []),
      (v: any) => (v.modelCalls[0].idempotencyKey = 'replaced'),
      (v: any) => (v.modelCalls[0].attemptId = 'new-attempt'),
      (v: any) => (v.modelCalls[0].executionId = 'foreign-execution'),
      (v: any) => (v.modelCalls[0].conversationId = 'foreign-conversation'),
      (v: any) => (v.modelCalls[0].generationRunId = 'other-run'),
      (v: any) => v.modelCalls.push({ ...v.modelCalls[0], id: 'extra-call' }),
      (v: any) => (v.batches[0].executionId = 'foreign-execution'),
      (v: any) => (v.batches[0].modelCallId = 'foreign-call'),
    ]) {
      const changed = structuredClone(after);
      mutation(changed);
      expect(() => assertCrashRecovery({ ...input, after: changed })).toThrow();
    }
    const missing = structuredClone(before);
    missing.modelCalls = [];
    expect(() => assertCrashRecovery({ ...input, before: missing })).toThrow('ANCHOR_MISSING');
    const rewritten = structuredClone(after);
    rewritten.modelCalls[0].preparedAt = 'changed';
    expect(() => assertCrashRecovery({ ...input, after: rewritten })).toThrow('MODEL_CALL_IDENTITY');
  } finally {
    writer.close();
    await rm(root, { recursive: true, force: true });
  }
});
