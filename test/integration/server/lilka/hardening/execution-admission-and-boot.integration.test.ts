import { describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { jsonSchema, stepCountIs, streamText, tool } from 'ai';
import { DataSource } from 'typeorm';
import { initializeLilkaDataSource } from '@/server/lilka/bootstrap/initialize-lilka-data-source';
import { AdmissionJournal, admissionJournalFor } from '@/server/lilka/messages/domain/services/admission-journal';
import { admittedLanguageModel, ExecutionAdmission, InferencePhaseAdmission } from '@/server/lilka/messages/domain/services/execution-admission';
import { CustomOpenAiCompatibleProviderFactory } from '@/server/shared/modules/ai/custom-openai.port';
import { startModelFixture } from '../../../../fixtures/model-http';

describe('ExecutionAdmission concurrency, cancellation and HTTP SDK boundaries', () => {
  for (const count of [1, 4, 16, 40])
    test(`admission bounds ${count} requests across two teams`, async () => {
      const admission = new ExecutionAdmission({ desktop: 3, team: 2, provider: 2, queued: 100 });
      let active = 0,
        max = 0;
      await Promise.all(
        Array.from({ length: count }, async (_, index) => {
          const lease = await admission.acquire({ team: `t${index % 2}`, provider: `p${index % 3}` });
          active++;
          max = Math.max(max, active);
          const snap = admission.snapshot();
          expect(snap.running).toBeLessThanOrEqual(3);
          expect(Object.values(snap.teams).every((n) => n <= 2)).toBe(true);
          expect(Object.values(snap.providers).every((n) => n <= 2)).toBe(true);
          await new Promise((r) => setTimeout(r, 1));
          active--;
          lease.release();
          lease.release();
        }),
      );
      expect(max).toBeLessThanOrEqual(3);
      expect(admission.snapshot().running).toBe(0);
    });

  test('cancel before grant and immediately after grant fences provider dispatch', async () => {
    const admission = new ExecutionAdmission({ desktop: 1, team: 1, provider: 1, queued: 1 });
    const held = await admission.acquire({ team: 't', provider: 'p' });
    const abort = new AbortController();
    const waiting = admission.acquire({ team: 't', provider: 'p', signal: abort.signal });
    await expect(admission.acquire({ team: 't', provider: 'p' })).rejects.toThrow('ADMISSION_QUEUE_FULL');
    abort.abort();
    await expect(waiting).rejects.toThrow('ADMISSION_CANCELLED');
    held.release();
    const controller = new AbortController();
    let dispatches = 0;
    const model = admittedLanguageModel(
      {
        async doGenerate() {
          dispatches++;
          return 'ok';
        },
      },
      { team: 't', provider: 'p', signal: controller.signal },
      admission,
    );
    const result = model.doGenerate();
    controller.abort();
    await expect(result).rejects.toThrow('ADMISSION_CANCELLED');
    expect(dispatches).toBe(0);
    expect(admission.snapshot().running).toBe(0);
  });

  test('minimum capacity releases parent inference before child and ask_parent inference', async () => {
    const admission = new ExecutionAdmission({ desktop: 1, team: 1, provider: 1, queued: 10 });
    const model = admittedLanguageModel(
      {
        async doStream() {
          return {
            stream: new ReadableStream({
              start(c) {
                c.enqueue('provider');
                c.close();
              },
            }),
          };
        },
      },
      { team: 'root', provider: 'p' },
      admission,
    );
    const infer = async () => {
      const result = await model.doStream();
      const reader = result.stream.getReader();
      while (!(await reader.read()).done) {}
    };
    await infer();
    await infer();
    await infer();
    await infer();
    expect(admission.snapshot().running).toBe(0);
  });

  test('real HTTP SDK nested parent child ask_parent completes at minimum provider capacity', async () => {
    const call = (id: string, name: string) => ({ toolCall: { index: 0, id, name, arguments: '{}' } });
    const fixture = await startModelFixture({
      scenario: {
        id: 'minimum-admission-nested',
        turns: [
          { id: 'root-spawn', expect: { model: 'fixture-model', lastUserMessage: 'root' }, chunks: [call('spawn', 'spawn')], finishReason: 'tool_calls' },
          { id: 'child-asks', expect: { model: 'fixture-model', lastUserMessage: 'child' }, chunks: [call('ask', 'ask_parent')], finishReason: 'tool_calls' },
          { id: 'parent-answers', expect: { model: 'fixture-model', lastUserMessage: 'question' }, chunks: [{ text: 'NEEDED_ANSWER' }] },
          {
            id: 'child-completes',
            expect: {
              model: 'fixture-model',
              lastUserMessage: 'child',
              validate(body) {
                if (!JSON.stringify(body.messages.filter((m) => m.role === 'tool')).includes('NEEDED_ANSWER')) throw Error('MISSING_PARENT_ANSWER');
              },
            },
            chunks: [{ text: 'CHILD_RESULT' }],
          },
          {
            id: 'root-completes',
            expect: {
              model: 'fixture-model',
              lastUserMessage: 'root',
              validate(body) {
                if (!JSON.stringify(body.messages.filter((m) => m.role === 'tool')).includes('CHILD_RESULT')) throw Error('MISSING_CHILD_RESULT');
              },
            },
            chunks: [{ text: 'ROOT_RESULT' }],
          },
        ],
      },
    });
    try {
      const base = await new CustomOpenAiCompatibleProviderFactory().create({
        modelName: 'fixture-model',
        providerName: 'desktop-fixture',
        baseUrl: fixture.baseUrl,
        apiKey: 'fixture-only',
        authFields: [],
      });
      const admission = new ExecutionAdmission({ desktop: 1, team: 1, provider: 1, queued: 8 });
      const model = admittedLanguageModel(base as object, { team: 'root', provider: 'fixture' }, admission) as typeof base;
      const infer = async (prompt: string, tools: any = {}) => {
        const result = streamText({ model, prompt, tools, stopWhen: stepCountIs(4) });
        return await result.text;
      };
      const tools = {
        spawn: tool({
          inputSchema: jsonSchema({ type: 'object', properties: {} }),
          execute: async () =>
            infer('child', { ask_parent: tool({ inputSchema: jsonSchema({ type: 'object', properties: {} }), execute: async () => infer('question') }) }),
        }),
      };
      expect(await infer('root', tools)).toBe('ROOT_RESULT');
      fixture.assertComplete();
      expect(admission.snapshot()).toMatchObject({ running: 0, queued: 0 });
    } finally {
      await fixture.close();
    }
  });

  test('opaque prompt phases preserve tool ownership and admit nested work at capacity one', async () => {
    const admission = new ExecutionAdmission({ desktop: 1, team: 1, provider: 1, queued: 4 });
    const parent = new InferencePhaseAdmission({ team: 't', provider: 'p' }, admission);
    await parent.enter();
    expect(admission.snapshot().running).toBe(1);
    parent.toolStarted('join');
    expect(admission.snapshot().running).toBe(0);
    const child = await admission.acquire({ team: 't', provider: 'p' });
    expect(admission.snapshot().running).toBe(1);
    child.release();
    await Promise.all([parent.toolFinished('join'), parent.enter()]);
    expect(admission.snapshot().running).toBe(1);
    parent.close();
    expect(admission.snapshot().running).toBe(0);
    const held = await admission.acquire({ team: 't', provider: 'p' });
    const blocked = new InferencePhaseAdmission({ team: 't', provider: 'p' }, admission);
    const pending = blocked.enter();
    blocked.close();
    await expect(pending).rejects.toThrow('ADMISSION_CANCELLED');
    held.release();
    expect(admission.snapshot().queued).toBe(0);
  });

  test('dispatch cancellation wins while durable beforeDispatch is in flight', async () => {
    const admission = new ExecutionAdmission({ desktop: 1, team: 1, provider: 1, queued: 2 });
    const abort = new AbortController();
    let dispatches = 0;
    const model = admittedLanguageModel(
      {
        async doGenerate() {
          dispatches++;
          return 'ok';
        },
      },
      {
        team: 't',
        provider: 'p',
        signal: abort.signal,
        beforeDispatch: async () => {
          abort.abort();
        },
      },
      admission,
    );
    await expect(model.doGenerate()).rejects.toThrow('ADMISSION_CANCELLED');
    expect(dispatches).toBe(0);
    expect(admission.snapshot().running).toBe(0);
  });

  test('abort without stream consumer holds lease until provider cancellation acknowledges', async () => {
    const admission = new ExecutionAdmission({ desktop: 1, team: 1, provider: 1, queued: 2 });
    const abort = new AbortController();
    let cancelled = false;
    let acknowledge!: () => void;
    const barrier = new Promise<void>((resolve) => {
      acknowledge = resolve;
    });
    const model = admittedLanguageModel(
      {
        async doStream() {
          return {
            stream: new ReadableStream({
              start(controller) {
                controller.enqueue('buffered');
              },
              async cancel() {
                cancelled = true;
                await barrier;
              },
            }),
          };
        },
      },
      { team: 't', provider: 'p', signal: abort.signal },
      admission,
    );
    const result = await model.doStream();
    await Promise.resolve();
    abort.abort();
    await Promise.resolve();
    expect(cancelled).toBe(true);
    expect(admission.snapshot().running).toBe(1);
    acknowledge();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(admission.snapshot().running).toBe(0);
    await result.stream.cancel();
  });

  test('oldest eligible provider work progresses without blocked-provider head-of-line deadlock', async () => {
    const admission = new ExecutionAdmission({ desktop: 2, team: 2, provider: 1, queued: 4 });
    const held = await admission.acquire({ team: 'a', provider: 'blocked' });
    const order: string[] = [];
    const first = admission.acquire({ team: 'a', provider: 'blocked' }).then(async (lease) => {
      order.push('first');
      await lease.release();
    });
    const second = admission.acquire({ team: 'a', provider: 'blocked' }).then(async (lease) => {
      order.push('second');
      await lease.release();
    });
    const independent = await admission.acquire({ team: 'b', provider: 'available' });
    order.push('independent');
    await independent.release();
    expect(order).toEqual(['independent']);
    await held.release();
    await Promise.all([first, second]);
    expect(order).toEqual(['independent', 'first', 'second']);
  });

  test('actual HTTP SDK cancellation releases provider ownership and never dispatches continuation', async () => {
    const fixture = await startModelFixture({
      scenario: {
        id: 'admitted-real-cancel',
        turns: [{ id: 'blocked', expect: { model: 'fixture-model', lastUserMessage: 'blocked' }, chunks: [{ barrier: 'hold' }], expectedOutcome: 'cancelled' }],
      },
    });
    try {
      const base = await new CustomOpenAiCompatibleProviderFactory().create({
        modelName: 'fixture-model',
        providerName: 'fixture',
        baseUrl: fixture.baseUrl,
        apiKey: 'fixture-only',
        authFields: [],
      });
      const admission = new ExecutionAdmission({ desktop: 1, team: 1, provider: 1, queued: 2 });
      const abort = new AbortController();
      const model = admittedLanguageModel(base as object, { team: 't', provider: 'p', signal: abort.signal }, admission) as typeof base;
      const response = streamText({ model, prompt: 'blocked', abortSignal: abort.signal });
      const reading = response.text.then(
        (text) => ({ text }),
        (error) => ({ error }),
      );
      await fixture.waitForEvent((event) => event.type === 'barrier');
      abort.abort();
      await reading;
      await fixture.waitForEvent((event) => event.type === 'cancelled');
      expect(admission.snapshot().running).toBe(0);
      expect(fixture.events.filter((event) => event.type === 'accepted').length).toBe(1);
      fixture.assertComplete();
    } finally {
      await fixture.close();
    }
  });
});

describe('AdmissionJournal boot recovery and DataSource reopen guards', () => {
  const scope = { team: 'team', provider: 'provider' };
  async function bootFixture() {
    if (!process.env.LILKA_DATA_DIR) throw Error('LILKA_DATA_DIR_REQUIRED');
    const filename = join(process.env.LILKA_DATA_DIR, `admission-boot-${randomUUID()}.sqlite`);
    const open = () => new DataSource({ type: 'sqlite', database: filename, entities: [] }).initialize();
    return { db: await open(), open };
  }

  test('eager epoch boot interrupts only old queued/running/suspended states without any new inference record', async () => {
    const f = await bootFixture();
    try {
      const old = new AdmissionJournal(f.db, 'old');
      for (const state of ['queued', 'running', 'suspended', 'cancelled', 'failed'] as const) await old.record(state, scope, state);
      await f.db.destroy();
      await f.db.initialize();
      const current = new AdmissionJournal(f.db, 'new');
      await Promise.all([current.initialize(), current.initialize()]);
      const rows = await f.db.query('SELECT requestId,epoch,state FROM execution_admission_state ORDER BY requestId');
      expect(rows).toEqual([
        { requestId: 'cancelled', epoch: 'old', state: 'cancelled' },
        { requestId: 'failed', epoch: 'old', state: 'failed' },
        { requestId: 'queued', epoch: 'old', state: 'interrupted' },
        { requestId: 'running', epoch: 'old', state: 'interrupted' },
        { requestId: 'suspended', epoch: 'old', state: 'interrupted' },
      ]);
      expect(current.snapshot().pending).toBe(0);
      expect((await f.db.query('SELECT COUNT(*) AS count FROM execution_admission_state'))[0].count).toBe(5);
    } finally {
      await f.db.destroy();
    }
  });

  test('current epoch active records are immutable across initialized peers, new DataSource and same-object reopen', async () => {
    const f = await bootFixture();
    let other: DataSource | undefined;
    try {
      const journal = admissionJournalFor(f.db)!;
      await journal.initialize();
      await journal.record('live', scope, 'running');
      const before = await f.db.query('SELECT * FROM execution_admission_state');
      other = await f.open();
      await admissionJournalFor(other)!.initialize();
      expect(await other.query('SELECT * FROM execution_admission_state')).toEqual(before);
      await other.destroy();
      other = undefined;
      await f.db.destroy();
      await f.db.initialize();
      const reopened = admissionJournalFor(f.db)!;
      expect(reopened).not.toBe(journal);
      await reopened.initialize();
      expect(await f.db.query('SELECT * FROM execution_admission_state')).toEqual(before);
      await reopened.record('next', scope, 'queued');
      expect(reopened.snapshot().pending).toBe(0);
    } finally {
      if (other?.isInitialized) await other.destroy();
      await f.db.destroy();
    }
  });

  test('boot update failure is atomic and cached; new connection can explicitly recover', async () => {
    const f = await bootFixture();
    try {
      const old = new AdmissionJournal(f.db, 'old');
      await old.record('one', scope, 'running');
      await old.record('two', scope, 'suspended');
      await f.db.query(
        "CREATE TRIGGER reject_boot BEFORE UPDATE ON execution_admission_state WHEN NEW.requestId='two' BEGIN SELECT RAISE(ABORT,'boot update failure'); END",
      );
      const before = await f.db.query('SELECT * FROM execution_admission_state ORDER BY requestId');
      const current = new AdmissionJournal(f.db, 'new');
      await expect(current.initialize()).rejects.toThrow('boot update failure');
      expect(await f.db.query('SELECT * FROM execution_admission_state ORDER BY requestId')).toEqual(before);
      await f.db.query('DROP TRIGGER reject_boot');
      await expect(current.initialize()).rejects.toThrow('boot update failure');
      await f.db.destroy();
      await f.db.initialize();
      await current.initialize();
      expect(await f.db.query('SELECT DISTINCT state FROM execution_admission_state')).toEqual([{ state: 'interrupted' }]);
    } finally {
      await f.db.destroy();
    }
  });

  test('real application DataSource initializer awaits old-epoch reconciliation before returning ready', async () => {
    const f = await bootFixture();
    let reopened: DataSource | undefined;
    try {
      const old = new AdmissionJournal(f.db, 'previous-process');
      await old.record('old-running', scope, 'running');
      await old.record('old-suspended', scope, 'suspended');
      const database = f.db.options.database;
      await f.db.destroy();
      reopened = await initializeLilkaDataSource({ type: 'sqlite', database: database as string, entities: [], synchronize: false });
      expect(await reopened.query('SELECT requestId,state FROM execution_admission_state ORDER BY requestId')).toEqual([
        { requestId: 'old-running', state: 'interrupted' },
        { requestId: 'old-suspended', state: 'interrupted' },
      ]);
      expect(admissionJournalFor(reopened)!.snapshot().pending).toBe(0);
    } finally {
      if (reopened?.isInitialized) await reopened.destroy();
      if (f.db.isInitialized) await f.db.destroy();
    }
  });

  test('factory refuses a reopened handle while the previous journal still owns a real pending SQLite operation', async () => {
    const f = await bootFixture();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const original = f.db.query.bind(f.db);
    try {
      const journal = admissionJournalFor(f.db)!;
      await journal.initialize();
      const runner = f.db.createQueryRunner(),
        query = runner.query.bind(runner);
      let entered!: () => void;
      const ready = new Promise<void>((resolve) => {
        entered = resolve;
      });
      runner.query = async (sql, parameters, useStructuredResult) => {
        if (sql.startsWith('INSERT INTO execution_admission_state(')) {
          entered();
          await gate;
        }
        return query(sql, parameters, useStructuredResult);
      };
      const record = journal.record('held', scope, 'queued');
      const settled = record.then(
        () => undefined,
        (error) => error,
      );
      await ready;
      expect(journal.snapshot().pending).toBe(1);
      await f.db.destroy();
      await f.db.initialize();
      expect(() => admissionJournalFor(f.db)).toThrow('ADMISSION_JOURNAL_REOPEN_PENDING');
      release();
      await settled;
      runner.query = query;
      expect(journal.snapshot().pending).toBe(0);
    } finally {
      release();
      f.db.query = original;
      if (f.db.isInitialized) await f.db.destroy();
    }
  });
});
