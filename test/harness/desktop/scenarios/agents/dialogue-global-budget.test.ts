import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { SubagentDialogueCoordinator } from '@/server/lilka/messages/domain/services/subagent-dialogue-coordinator.service';
import { dialogueResourceSnapshot, desktopStreamBudget } from '@/server/lilka/messages/domain/services/stream-resource-budget';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
const run = () => randomUUID() as UUID;
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test('many suspended runs share dialogue stage and aggregate budget; owner completion returns every credit', async () => {
  const coordinator = new SubagentDialogueCoordinator();
  const scopes: UUID[] = [];
  const baseline = desktopStreamBudget.snapshot().usedBytes;
  try {
    let rejected = false;
    for (let index = 0; index < 32; index++) {
      const id = run();
      scopes.push(id);
      try {
        coordinator.enqueueQuestion({ runId: id, subagentId: 'worker', depth: 1, question: 'x'.repeat(512 * 1024) });
      } catch {
        rejected = true;
        break;
      }
    }
    expect(rejected).toBe(true);
    expect(dialogueResourceSnapshot().usedBytes).toBeLessThanOrEqual(8 * 1024 * 1024);
    expect(dialogueResourceSnapshot().liveQuestions).toBeGreaterThan(1);
    expect(desktopStreamBudget.snapshot().usedBytes - baseline).toBe(dialogueResourceSnapshot().usedBytes);
    for (const id of scopes) coordinator.cancelAll(id);
    expect(dialogueResourceSnapshot().usedBytes).toBe(0);
    expect(dialogueResourceSnapshot().liveScopes).toBe(0);
    expect(desktopStreamBudget.snapshot().usedBytes).toBe(baseline);
  } finally {
    await coordinator.onModuleDestroy();
  }
});

test('tiny run IDs cannot create unbounded live questions or scopes; context counts also reserve bytes', async () => {
  const coordinator = new SubagentDialogueCoordinator();
  const scopes: UUID[] = [];
  try {
    for (let index = 0; index < 1024; index++) {
      const id = run();
      scopes.push(id);
      coordinator.enqueueQuestion({ runId: id, subagentId: 'w', depth: 0, question: '?' });
    }
    expect(() => coordinator.enqueueQuestion({ runId: run(), subagentId: 'w', depth: 0, question: '?' })).toThrow();
    expect(dialogueResourceSnapshot().liveScopes).toBe(1024);
    for (const id of scopes) coordinator.cancelAll(id);
    const id = run();
    await coordinator.consumeContext(id, ['c'.repeat(1024)]);
    expect(dialogueResourceSnapshot().usedBytes).toBeGreaterThanOrEqual(2048 + 512);
    coordinator.cancelAll(id);
    expect(dialogueResourceSnapshot().usedBytes).toBe(0);
  } finally {
    await coordinator.onModuleDestroy();
  }
});

test('cancel retains credits through blocked real SQLite writer and terminal persistence; failed insert reclaims credits', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const db = await new DataSource({
    type: 'sqlite',
    database: join(process.env.LILKA_DATA_DIR, `dialogue-global-${randomUUID()}.sqlite`),
    entities: [],
  }).initialize();
  const coordinator = new SubagentDialogueCoordinator(db);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  try {
    await coordinator.onModuleInit();
    let entered!: () => void;
    const ready = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const writer = runSerializedTransaction(db, async () => {
      entered();
      await gate;
    });
    await ready;
    const id = run();
    const pending = coordinator.enqueueQuestion({ runId: id, subagentId: 'w', depth: 1, question: 'HELD' });
    await tick();
    coordinator.cancelAll(id);
    const held = dialogueResourceSnapshot().usedBytes;
    expect(held).toBeGreaterThan(0);
    await tick();
    expect(dialogueResourceSnapshot().usedBytes).toBe(held);
    release();
    await writer;
    expect((await pending.promise).status).toBe('cancelled');
    await coordinator.flushDialogue(id);
    await tick();
    expect(dialogueResourceSnapshot().usedBytes).toBe(0);
    const rows = await db.query('SELECT state FROM subagent_dialogue_record');
    expect(rows).toEqual([{ state: 'cancelled' }]);
    await db.query("CREATE TRIGGER fail_question BEFORE INSERT ON subagent_dialogue_record BEGIN SELECT RAISE(ABORT,'fixture insert failed'); END");
    const failed = coordinator.enqueueQuestion({ runId: run(), subagentId: 'w', depth: 1, question: 'FAILED' });
    expect((await failed.promise).status).toBe('error');
    await tick();
    expect(dialogueResourceSnapshot().usedBytes).toBe(0);
    expect(dialogueResourceSnapshot().liveScopes).toBe(0);
  } finally {
    release();
    await coordinator.onModuleDestroy();
    await db.destroy();
  }
});

test('failed context reservation and shutdown reject new ownership without leaving empty scopes', async () => {
  const coordinator = new SubagentDialogueCoordinator();
  const release = desktopStreamBudget.reserve(desktopStreamBudget.maxBytes - 512);
  try {
    await expect(coordinator.consumeContext(run(), ['cannot fit'])).rejects.toThrow();
    expect(() => coordinator.beginContextUse(run())).toThrow();
    expect(dialogueResourceSnapshot().liveScopes).toBe(0);
    expect(dialogueResourceSnapshot().usedBytes).toBe(0);
  } finally {
    release();
    await coordinator.onModuleDestroy();
  }
  await expect(coordinator.consumeContext(run(), ['after destroy'])).rejects.toThrow('SHUTDOWN');
  expect(() => coordinator.enqueueQuestion({ runId: run(), subagentId: 'w', depth: 0, question: 'after destroy' })).toThrow('SHUTDOWN');
  expect(dialogueResourceSnapshot().usedBytes).toBe(0);
});

test('concurrent failed context operation does not release a later successful context owner', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const db = await new DataSource({
    type: 'sqlite',
    database: join(process.env.LILKA_DATA_DIR, `context-race-${randomUUID()}.sqlite`),
    entities: [],
  }).initialize();
  const coordinator = new SubagentDialogueCoordinator(db);
  const id = run();
  try {
    await coordinator.onModuleInit();
    await db.query(
      "CREATE TRIGGER reject_first_context BEFORE INSERT ON subagent_dialogue_context_budget WHEN NEW.bytes=3 BEGIN SELECT RAISE(ABORT,'first fails'); END",
    );
    const [a, b] = await Promise.allSettled([coordinator.consumeContext(id, ['AAA']), coordinator.consumeContext(id, ['BBBB'])]);
    expect(a.status).toBe('rejected');
    expect(b.status).toBe('fulfilled');
    expect(dialogueResourceSnapshot().liveScopes).toBe(1);
    expect(dialogueResourceSnapshot().usedBytes).toBeGreaterThanOrEqual(512 + 256 + 8);
    expect((await db.query('SELECT bytes FROM subagent_dialogue_context_budget'))[0].bytes).toBe(4);
    coordinator.cancelAll(id);
    expect(dialogueResourceSnapshot().usedBytes).toBe(0);
  } finally {
    await coordinator.onModuleDestroy();
    await db.destroy();
  }
});

test('raw over-limit per-run history is rejected using SQL metadata before any history body read', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const db = await new DataSource({
    type: 'sqlite',
    database: join(process.env.LILKA_DATA_DIR, `dialogue-raw-${randomUUID()}.sqlite`),
    entities: [],
  }).initialize();
  const coordinator = new SubagentDialogueCoordinator(db);
  try {
    await coordinator.onModuleInit();
    for (const oversized of [false, true]) {
      const id = run();
      for (let index = 0; index < (oversized ? 1 : 129); index++) {
        const questionId = randomUUID();
        const payload = JSON.stringify({ questionId, runId: id, subagentId: 'w', depth: 1, question: oversized ? 'x'.repeat(2 * 1024 * 1024) : 'q' });
        await db.query("INSERT INTO subagent_dialogue_record VALUES(?,?,?,'answered',?,?)", [
          questionId,
          id,
          'w',
          payload,
          JSON.stringify({ status: 'answered', answer: 'a' }),
        ]);
      }
      const queries: string[] = [];
      const original = db.logger.logQuery;
      db.logger.logQuery = (query) => {
        queries.push(query);
      };
      try {
        const added = coordinator.enqueueQuestion({ runId: id, subagentId: 'w2', depth: 1, question: 'new' });
        expect(await added.promise).toEqual({ status: 'error', error: 'SUBAGENT_DIALOGUE_BUDGET_EXCEEDED' });
        await expect(coordinator.readDurableDialogue(id)).rejects.toThrow('BUDGET_EXCEEDED');
        expect(queries.some((query) => /SELECT (questionId,)?payload,outcome FROM/.test(query))).toBe(false);
      } finally {
        db.logger.logQuery = original;
        coordinator.cancelAll(id);
        await tick();
      }
    }
    expect(dialogueResourceSnapshot().usedBytes).toBe(0);
  } finally {
    await coordinator.onModuleDestroy();
    await db.destroy();
  }
});

test('durable getter keeps SQL payload credit during cancel and rejects a late unowned read result', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const db = await new DataSource({
    type: 'sqlite',
    database: join(process.env.LILKA_DATA_DIR, `dialogue-read-${randomUUID()}.sqlite`),
    entities: [],
  }).initialize();
  const coordinator = new SubagentDialogueCoordinator(db),
    id = run();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let entered!: () => void;
  const ready = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const original = db.query.bind(db);
  try {
    await coordinator.onModuleInit();
    const questionId = randomUUID();
    await db.query("INSERT INTO subagent_dialogue_record VALUES(?,?,?,'answered',?,?)", [
      questionId,
      id,
      'w',
      JSON.stringify({ questionId, runId: id, subagentId: 'w', depth: 1, question: 'q' }),
      JSON.stringify({ status: 'answered', answer: 'a' }),
    ]);
    const first = await coordinator.readDurableDialogue(id);
    expect(first[0].outcome).toEqual({ status: 'answered', answer: 'a' });
    const previouslyHeld = dialogueResourceSnapshot().usedBytes;
    db.query = async (query, parameters, runner) => {
      if (query.startsWith('SELECT payload,outcome FROM')) throw new Error('fixture read failure');
      return original(query, parameters, runner);
    };
    await expect(coordinator.readDurableDialogue(id)).rejects.toThrow('fixture read failure');
    expect(dialogueResourceSnapshot().usedBytes).toBe(previouslyHeld);
    db.query = async (query, parameters, runner) => {
      if (query.startsWith('SELECT payload,outcome FROM')) {
        entered();
        await gate;
      }
      return original(query, parameters, runner);
    };
    const reading = coordinator.readDurableDialogue(id);
    const failed = reading.then(
      () => undefined,
      (error) => error,
    );
    await ready;
    coordinator.cancelAll(id);
    expect(dialogueResourceSnapshot().usedBytes).toBeGreaterThan(0);
    let destroyed = false;
    const destruction = coordinator.onModuleDestroy().then(() => {
      destroyed = true;
    });
    await tick();
    expect(destroyed).toBe(false);
    release();
    expect(String(await failed)).toContain('SCOPE_CLOSING');
    await destruction;
    expect(dialogueResourceSnapshot().usedBytes).toBe(0);
    expect(dialogueResourceSnapshot().liveScopes).toBe(0);
  } finally {
    release();
    db.query = original;
    await coordinator.onModuleDestroy();
    await db.destroy();
  }
});

test('cancelled context writer cannot resume prompt construction after its owner closes', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const db = await new DataSource({
    type: 'sqlite',
    database: join(process.env.LILKA_DATA_DIR, `context-cancel-${randomUUID()}.sqlite`),
    entities: [],
  }).initialize();
  const coordinator = new SubagentDialogueCoordinator(db),
    id = run();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let entered!: () => void;
  const ready = new Promise<void>((resolve) => {
    entered = resolve;
  });
  try {
    await coordinator.onModuleInit();
    const writer = runSerializedTransaction(db, async () => {
      entered();
      await gate;
    });
    await ready;
    const context = coordinator.consumeContext(id, ['must not resume']);
    const outcome = context.then(
      () => undefined,
      (error) => error,
    );
    await tick();
    coordinator.cancelAll(id);
    expect(dialogueResourceSnapshot().usedBytes).toBeGreaterThan(0);
    release();
    await writer;
    expect(String(await outcome)).toContain('SCOPE_CLOSING');
    expect(await db.query('SELECT runId FROM subagent_dialogue_context_budget')).toEqual([]);
    expect(dialogueResourceSnapshot().usedBytes).toBe(0);
  } finally {
    release();
    await coordinator.onModuleDestroy();
    await db.destroy();
  }
});

test('cancel retains live answer context until its actual consumer settles and bounds generated fragments before concatenation', async () => {
  const coordinator = new SubagentDialogueCoordinator(),
    id = run();
  const release = coordinator.beginContextUse(id);
  await coordinator.consumeContext(id, ['input context']);
  coordinator.retainAnswerFragment(id, 'answer');
  coordinator.cancelAll(id);
  expect(dialogueResourceSnapshot().usedBytes).toBeGreaterThan(0);
  expect(() => coordinator.retainAnswerFragment(id, 'late answer')).toThrow('SCOPE_CLOSING');
  release();
  expect(dialogueResourceSnapshot().usedBytes).toBe(0);
  const second = run();
  const done = coordinator.beginContextUse(second);
  expect(() => coordinator.retainAnswerFragment(second, 'x'.repeat(1024 * 1024 + 1))).toThrow('BUDGET_EXCEEDED');
  coordinator.cancelAll(second);
  done();
  await coordinator.onModuleDestroy();
  expect(dialogueResourceSnapshot().usedBytes).toBe(0);
});
