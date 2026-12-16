import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { DataSource, EntitySchema, type EntitySchemaOptions, getMetadataArgsStorage } from 'typeorm';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import type { InterruptedAssistantPersistence } from '@/server/lilka/messages/domain/repositories/messages.repository';
import { ConversationGenerationRunService } from '@/server/lilka/messages/domain/services/conversation-generation-run.service';
import { FullPersistenceRecovery, fullPersistenceRecovery, isSqliteFull } from '@/server/lilka/messages/domain/services/full-persistence-recovery';
import { MessagesRepositoryAdapter } from '@/server/lilka/messages/outbound/adapters/messages.repository.adapter';
import { desktopStreamBudget, StreamRunRetention } from '@/server/shared/helpers/http/stream-resource-budget';
import {
  runSerializedManagerTransaction,
  runSerializedRepositoryWrite,
  runSerializedTransaction,
  sqliteTransactionSnapshot,
  sqliteWriteQueueSnapshot,
} from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';

describe('SQLite serialized transaction state under SQLITE_FULL', () => {
  test('actual FULL inside serialized transaction preserves clean driver state and independent-reader visibility', async () => {
    if (!process.env.LILKA_DATA_DIR) throw Error('LILKA_DATA_DIR_REQUIRED');
    const filename = join(process.env.LILKA_DATA_DIR, `transaction-full-${randomUUID()}.sqlite`),
      db = await new DataSource({ type: 'sqlite', database: filename, entities: [] }).initialize();
    try {
      await db.query('PRAGMA journal_mode=WAL');
      await db.query('CREATE TABLE proof(id TEXT PRIMARY KEY,body TEXT)');
      await db.query('INSERT INTO proof VALUES(?,?)', ['before', 'CONFIRMED']);
      const [{ page_count: pages }] = await db.query('PRAGMA page_count');
      await db.query(`PRAGMA max_page_count=${Number(pages)}`);
      let failure: unknown;
      try {
        await runSerializedTransaction(db, async (manager) => {
          await manager.query('INSERT INTO proof VALUES(?,?)', ['rejected', 'UNCOMMITTED'.repeat(100000)]);
        });
      } catch (error) {
        failure = error;
      }
      expect(isSqliteFull(failure)).toBe(true);
      let secondFailure: unknown;
      try {
        await runSerializedTransaction(db, async (manager) => {
          await manager.query('INSERT INTO proof VALUES(?,?)', ['rejected-again', 'UNCOMMITTED'.repeat(100000)]);
        });
      } catch (error) {
        secondFailure = error;
      }
      expect(isSqliteFull(secondFailure)).toBe(true);
      expect(sqliteTransactionSnapshot(db)).toMatchObject({ active: false, depth: 0, poisoned: false });
      expect(sqliteWriteQueueSnapshot(db)).toBeDefined();
      await db.query('PRAGMA max_page_count=2147483646');
      await runSerializedTransaction(db, async (manager) => {
        await manager.query('INSERT INTO proof VALUES(?,?)', ['after', 'COMMITTED_RECOVERY']);
      });
      const local = await db.query('SELECT id,body FROM proof ORDER BY id');
      const independent = new Database(filename, { readonly: true });
      let observed: any;
      try {
        observed = independent.query('SELECT id,body FROM proof ORDER BY id').all();
      } finally {
        independent.close();
      }
      expect(sqliteTransactionSnapshot(db)).toMatchObject({ active: false, depth: 0, poisoned: false });
      expect(observed).toEqual(local);
      expect(local).toEqual([
        { id: 'after', body: 'COMMITTED_RECOVERY' },
        { id: 'before', body: 'CONFIRMED' },
      ]);
    } finally {
      await db.destroy();
    }
  });

  test('nested FULL cannot be swallowed into a false commit or authorize another nested write', async () => {
    if (!process.env.LILKA_DATA_DIR) throw Error('LILKA_DATA_DIR_REQUIRED');
    const db = await new DataSource({ type: 'sqlite', database: join(process.env.LILKA_DATA_DIR, `nested-full-${randomUUID()}.sqlite`) }).initialize();
    try {
      await db.query('CREATE TABLE proof(id TEXT PRIMARY KEY,body TEXT)');
      await db.query('INSERT INTO proof VALUES(?,?)', ['before', 'CONFIRMED']);
      const [{ page_count: pages }] = await db.query('PRAGMA page_count');
      await db.query(`PRAGMA max_page_count=${Number(pages)}`);
      let original: unknown,
        later = 0;
      let result: unknown;
      try {
        await runSerializedTransaction(db, async (manager) => {
          try {
            await runSerializedManagerTransaction(manager, (nested) => nested.query('INSERT INTO proof VALUES(?,?)', ['failed', 'x'.repeat(200000)]));
          } catch (error) {
            original = error;
          }
          try {
            await runSerializedRepositoryWrite({ manager }, async () => {
              later++;
              await manager.query('INSERT INTO proof VALUES(?,?)', ['FORBIDDEN', 'effect']);
            });
          } catch {}
        });
      } catch (error) {
        result = error;
      }
      expect(isSqliteFull(original)).toBe(true);
      expect(result).toBe(original);
      expect(later).toBe(0);
      expect(sqliteTransactionSnapshot(db)).toMatchObject({ active: false, depth: 0, poisoned: false });
      expect(await db.query('SELECT id FROM proof')).toEqual([{ id: 'before' }]);
    } finally {
      await db.destroy();
    }
  });

  test('external live transaction is preserved and rejected without rollback; legitimate ALS nesting still commits', async () => {
    const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      await db.query('CREATE TABLE proof(id TEXT)');
      const runner = db.createQueryRunner();
      await runner.startTransaction();
      await runner.query('INSERT INTO proof VALUES(?)', ['outer']);
      let attempted = 0;
      await expect(
        runSerializedManagerTransaction(runner.manager, async () => {
          attempted++;
        }),
      ).rejects.toThrow('outside its serialized owner');
      expect(attempted).toBe(0);
      expect(runner.isTransactionActive).toBe(true);
      expect(await runner.query('SELECT id FROM proof')).toEqual([{ id: 'outer' }]);
      await runner.rollbackTransaction();
      expect(await db.query('SELECT id FROM proof')).toEqual([]);
      await runSerializedTransaction(db, (manager) =>
        runSerializedManagerTransaction(manager, (nested) => nested.query('INSERT INTO proof VALUES(?)', ['legitimate'])),
      );
      expect(await db.query('SELECT id FROM proof')).toEqual([{ id: 'legitimate' }]);
    } finally {
      await db.destroy();
    }
  });

  test('failed repair probe poisons only the current handle, never resets flags or runs later writes, and reopen clears ownership', async () => {
    if (!process.env.LILKA_DATA_DIR) throw Error('LILKA_DATA_DIR_REQUIRED');
    const db = await new DataSource({ type: 'sqlite', database: join(process.env.LILKA_DATA_DIR, `poison-full-${randomUUID()}.sqlite`) }).initialize();
    try {
      await db.query('CREATE TABLE proof(id TEXT,body TEXT)');
      const [{ page_count: pages }] = await db.query('PRAGMA page_count');
      await db.query(`PRAGMA max_page_count=${Number(pages)}`);
      const runner = db.createQueryRunner(),
        query = runner.query.bind(runner);
      let begins = 0;
      runner.query = async (...args: Parameters<typeof runner.query>) => {
        if (args[0] === 'BEGIN TRANSACTION' && ++begins === 2) throw Object.assign(Error('controlled repair probe rejection'), { code: 'SQLITE_IOERR' });
        return query(...args);
      };
      let original: unknown;
      try {
        await runSerializedTransaction(db, (manager) => manager.query('INSERT INTO proof VALUES(?,?)', ['failed', 'x'.repeat(200000)]));
      } catch (error) {
        original = error;
      }
      expect(isSqliteFull(original)).toBe(true);
      expect(sqliteTransactionSnapshot(db)).toMatchObject({ active: true, depth: 1, poisoned: true });
      let attempted = 0;
      await expect(
        runSerializedTransaction(db, async () => {
          attempted++;
        }),
      ).rejects.toThrow('could not verify autocommit');
      expect(attempted).toBe(0);
      runner.query = query;
      await db.destroy();
      await db.initialize();
      await runSerializedTransaction(db, (manager) => manager.query('INSERT INTO proof VALUES(?,?)', ['reopened', 'owned']));
      expect(sqliteTransactionSnapshot(db)).toMatchObject({ active: false, depth: 0, poisoned: false });
    } finally {
      if (db.isInitialized) await db.destroy();
    }
  });
});

describe('FullPersistenceRecovery under real SQLITE_FULL pressure', () => {
  const logger = { info() {}, debug() {}, warn() {}, error() {}, setContext() {} };

  async function recoveryFixture() {
    if (!process.env.LILKA_DATA_DIR) throw Error('LILKA_DATA_DIR_REQUIRED');
    const columns = Object.fromEntries(
      getMetadataArgsStorage()
        .columns.filter((column) => column.target === MessageEntity)
        .map((column) => [
          column.propertyName,
          {
            ...column.options,
            ...(column.propertyName === 'id' ? { generated: 'uuid' as const } : {}),
            ...(column.mode === 'createDate' ? { createDate: true } : {}),
            ...(column.mode === 'updateDate' ? { updateDate: true } : {}),
          },
        ]),
    );
    const schema = new EntitySchema<MessageEntity>({
      name: 'MessageEntity',
      target: MessageEntity,
      tableName: 'message_entity',
      columns: columns as EntitySchemaOptions<MessageEntity>['columns'],
    });
    const db = await new DataSource({
      type: 'sqlite',
      database: join(process.env.LILKA_DATA_DIR, `full-recovery-${randomUUID()}.sqlite`),
      entities: [schema],
      synchronize: true,
    }).initialize();
    await db.query('CREATE TABLE pressure(id TEXT PRIMARY KEY,body TEXT)');
    await db.query('INSERT INTO pressure VALUES(?,?)', ['confirmed', 'CONFIRMED_CANONICAL_PREFIX']);
    const adapter = new MessagesRepositoryAdapter(db.getRepository(MessageEntity), logger as ConstructorParameters<typeof MessagesRepositoryAdapter>[1]);
    const conversationId = randomUUID() as UUID,
      runId = randomUUID(),
      options: InterruptedAssistantPersistence = {
        id: randomUUID() as UUID,
        lifecycleStatus: 'failed',
        executionId: randomUUID(),
        modelCallId: randomUUID(),
        at: new Date(),
      };
    const generation = { text: 'CONFIRMED_CANONICAL_PREFIX' + 'x'.repeat(128 * 1024), streamParts: [] };
    async function full() {
      const [{ page_count: pages }] = await db.query('PRAGMA page_count');
      await db.query(`PRAGMA max_page_count=${Number(pages)}`);
      try {
        await db.query('INSERT INTO pressure VALUES(?,?)', [randomUUID(), 'FORBIDDEN_UNCOMMITTED'.repeat(65536)]);
      } catch (error) {
        expect(isSqliteFull(error)).toBe(true);
        return error;
      }
      throw Error('EXPECTED_REAL_ENGINE_FULL');
    }
    const release = () => db.query('PRAGMA max_page_count=2147483646');
    return { db, adapter, conversationId, runId, options, generation, full, release };
  }

  test('real FULL release retries terminal persistence with caller-owned retained credit and one atomic failed identity', async () => {
    const f = await recoveryFixture(),
      before = desktopStreamBudget.snapshot().usedBytes,
      owner = new StreamRunRetention();
    owner.retain(f.generation);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const primary = await f.full(),
        recovery = fullPersistenceRecovery(primary)!;
      expect(recovery).toBe(fullPersistenceRecovery(primary));
      let attempts = 0;
      const pending = recovery.run(async () => {
        attempts++;
        try {
          return await f.adapter.createAssistantConversationMessage(f.conversationId, f.generation, null, f.runId, f.options);
        } catch (error) {
          if (!timer) {
            timer = setTimeout(() => void f.release(), 20);
          }
          throw error;
        }
      });
      expect(desktopStreamBudget.snapshot().usedBytes).toBeGreaterThan(before);
      const saved = await pending;
      expect(attempts).toBe(2);
      expect(saved.id).toBe(f.options.id);
      const rows = await f.db.getRepository(MessageEntity).find();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        id: f.options.id,
        generationRunId: f.runId,
        conversationId: f.conversationId,
        lifecycleStatus: 'failed',
        completedAt: null,
        executionId: f.options.executionId,
        modelCallId: f.options.modelCallId,
      });
      expect(rows[0].content).toBe(f.generation.text);
      expect(await f.db.query('SELECT id,body FROM pressure')).toEqual([{ id: 'confirmed', body: 'CONFIRMED_CANONICAL_PREFIX' }]);
    } finally {
      if (timer) clearTimeout(timer);
      owner.clear();
      await f.db.destroy();
    }
    expect(desktopStreamBudget.snapshot().usedBytes).toBe(before);
  });

  test('save committed then observer throws real FULL: retry reconciles same identity without payload overwrite or duplicate', async () => {
    const f = await recoveryFixture();
    try {
      const primary = await f.full();
      await f.release();
      let once = true;
      const saved = await fullPersistenceRecovery(primary)!.run(async () => {
        const row = await f.adapter.createAssistantConversationMessage(f.conversationId, f.generation, null, f.runId, f.options);
        if (once) {
          once = false;
          throw primary;
        }
        return row;
      });
      expect(saved.id).toBe(f.options.id);
      expect(await f.db.getRepository(MessageEntity).count()).toBe(1);
      expect((await f.db.getRepository(MessageEntity).findOneByOrFail({ id: f.options.id })).content).toBe(f.generation.text);
      const completed = await f.adapter.createAssistantConversationMessage(
        f.conversationId,
        { text: 'ALREADY_COMPLETED_CANONICAL', streamParts: [] },
        null,
        'already-success',
      );
      const retained = await f.adapter.createAssistantConversationMessage(
        f.conversationId,
        { text: 'FORBIDDEN_OVERWRITE', streamParts: [] },
        null,
        'already-success',
        { ...f.options, id: randomUUID() as UUID },
      );
      expect(retained.id).toBe(completed.id);
      expect((await f.db.getRepository(MessageEntity).findOneByOrFail({ id: completed.id })).lifecycleStatus).toBe('completed');
      expect((await f.db.getRepository(MessageEntity).findOneByOrFail({ id: completed.id })).content).toBe('ALREADY_COMPLETED_CANONICAL');
      await expect(f.adapter.createAssistantConversationMessage(randomUUID() as UUID, f.generation, null, f.runId, f.options)).rejects.toThrow(
        'owner mismatch',
      );
    } finally {
      await f.db.destroy();
    }
  });

  test('permanent genuine FULL exhausts bounded attempts, retains committed prefix and does not fake a terminal row', async () => {
    const f = await recoveryFixture();
    try {
      await f.full();
      const recovery = new FullPersistenceRecovery({ maxAttempts: 3, maxElapsedMs: 1000 });
      let attempts = 0,
        observed: unknown;
      try {
        await recovery.run(async () => {
          attempts++;
          return f.adapter.createAssistantConversationMessage(f.conversationId, f.generation, null, f.runId, f.options);
        });
      } catch (error) {
        observed = error;
      }
      expect(isSqliteFull(observed)).toBe(true);
      expect(attempts).toBe(3);
      expect(await f.db.getRepository(MessageEntity).count()).toBe(0);
      expect(await f.db.query('SELECT body FROM pressure')).toEqual([{ body: 'CONFIRMED_CANONICAL_PREFIX' }]);
      expect(await f.db.query('PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
    } finally {
      await f.db.destroy();
    }
  });

  test('nonFULL is never retried; one shared attempt budget spans successful and failed phases', async () => {
    const other = Error('schema defect');
    let count = 0;
    await expect(
      new FullPersistenceRecovery().run(async () => {
        count++;
        throw other;
      }),
    ).rejects.toBe(other);
    expect(count).toBe(1);
    expect(fullPersistenceRecovery(other)).toBeUndefined();
    const recovery = new FullPersistenceRecovery({ maxAttempts: 2, maxElapsedMs: 1000 });
    expect(await recovery.run(async () => 1)).toBe(1);
    const full = Object.assign(Error('SQLITE_FULL: database or disk is full'), { code: 'SQLITE_FULL' });
    await expect(
      recovery.run(async () => {
        throw full;
      }),
    ).rejects.toBe(full);
    let later = 0;
    await expect(recovery.run(async () => ++later)).rejects.toBe(full);
    expect(later).toBe(0);
  });

  test('actual run service keeps original FULL policy into terminal finally, retries real SQLite and settles without redispatch', async () => {
    const f = await recoveryFixture();
    let service: ConversationGenerationRunService | undefined, timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await f.db.query('CREATE TABLE run_state(id TEXT PRIMARY KEY,body TEXT)');
      let calls = 0,
        terminalAttempts = 0,
        primary: unknown;
      const repo = {
        upsert: async (data: Record<string, unknown>) => {
          await f.db.query('INSERT INTO run_state VALUES(?,?)', [data.id, JSON.stringify(data)]);
          return data;
        },
        update: async (id: string, data: Record<string, unknown>) => {
          if (data.status === 'error') {
            terminalAttempts++;
            try {
              await f.db.query('INSERT INTO pressure VALUES(?,?)', [randomUUID(), 'terminal-write'.repeat(32768)]);
            } catch (error) {
              if (!timer) timer = setTimeout(() => void f.release(), 20);
              throw error;
            }
          }
          const [row] = await f.db.query('SELECT body FROM run_state WHERE id=?', [id]);
          await f.db.query('UPDATE run_state SET body=? WHERE id=?', [JSON.stringify({ ...JSON.parse(row.body), ...data }), id]);
        },
        findActiveByConversationId: async () => null,
        findLatestByConversationId: async () => null,
        findByStatuses: async () => [],
        findById: async (id: string) => {
          const [row] = await f.db.query('SELECT body FROM run_state WHERE id=?', [id]);
          return row ? JSON.parse(row.body) : null;
        },
      };
      const generate = {
        execute: async function* () {
          calls++;
          primary = await f.full();
          fullPersistenceRecovery(primary);
          yield { type: 'text-delta', text: 'CONFIRMED' };
          throw primary;
        },
      };
      const args = [
        generate,
        repo,
        { acquireGeneration() {}, releaseGeneration() {} },
        {
          cancelPending() {},
          getPending() {
            return null;
          },
        },
        logger,
      ] as ConstructorParameters<typeof ConversationGenerationRunService>;
      service = new ConversationGenerationRunService(...args);
      const run = await service.start({ conversationId: f.conversationId, agentId: randomUUID() as UUID, userPrompt: 'only fixture' });
      for (let tick = 0; tick < 100; tick++) {
        const [row] = await f.db.query('SELECT body FROM run_state WHERE id=?', [run.runId]);
        if (JSON.parse(row.body).status === 'error') break;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      const [row] = await f.db.query('SELECT body FROM run_state WHERE id=?', [run.runId]);
      expect(JSON.parse(row.body).status).toBe('error');
      expect(JSON.parse(row.body).error).toContain('SQLITE_FULL');
      expect(terminalAttempts).toBe(2);
      expect(calls).toBe(1);
      expect(fullPersistenceRecovery(primary)).toBeDefined();
    } finally {
      if (timer) clearTimeout(timer);
      service?.onModuleDestroy();
      await f.db.destroy();
    }
  });
});
