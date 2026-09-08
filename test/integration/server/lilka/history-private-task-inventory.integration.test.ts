import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { historyPrivateTaskInventory } from '@/server/lilka/memories/domain/services/history-private-task-inventory';
import { purgeHistoryTaskMessages } from '@/server/lilka/memories/domain/services/history-task-message-purge';
import { purgeHistoryTaskPayloads } from '@/server/lilka/memories/domain/services/history-task-payload-purge';
import { purgeHistoryTaskSnapshots } from '@/server/lilka/memories/domain/services/history-task-snapshot-purge';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

it('inventories only matching immutable curation scopes and defers active runners', async () => {
  const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  try {
    await db.query('CREATE TABLE history_deletion_entity (id TEXT, principalId TEXT, batchIds TEXT)');
    await db.query('CREATE TABLE curation_batch_entity (id TEXT, authority TEXT, state TEXT)');
    await db.query('CREATE TABLE task_entity (id TEXT, status TEXT, executionRunnerId TEXT, triggerExecution TEXT)');
    const principalId = randomUUID(),
      operationId = randomUUID(),
      batchId = randomUUID();
    const authority = { principalId, batchId, target: { type: 'user', id: principalId } };
    await db.query('INSERT INTO history_deletion_entity VALUES (?,?,?)', [operationId, principalId, JSON.stringify([batchId])]);
    await db.query('INSERT INTO curation_batch_entity VALUES (?,?,?)', [batchId, JSON.stringify(authority), 'cancelled']);
    const add = async (status: string, runner: string | null, curation: unknown) => {
      const id = randomUUID();
      await db.query('INSERT INTO task_entity (id, status, executionRunnerId, triggerExecution) VALUES (?,?,?,?)', [
        id,
        status,
        runner,
        JSON.stringify({ curation }),
      ]);
      return id;
    };
    const terminal = await add('completed', null, authority);
    const active = await add('running', 'runner', authority);
    const finishing = await add('completed', 'runner', authority);
    await add('completed', null, { ...authority, principalId: randomUUID() });
    await add('completed', null, { ...authority, target: { type: 'project', id: principalId } });
    await add('completed', null, { ...authority, target: { type: 'user', id: randomUUID() } });
    await add('completed', null, null);
    const result = await historyPrivateTaskInventory(db.manager, operationId, principalId);
    expect(result.tasks).toHaveLength(3);
    expect(result.tasks.find((task) => task.id === terminal)?.disposition).toBe('terminal-candidate');
    expect(result.tasks.find((task) => task.id === active)?.disposition).toBe('wait-for-stop');
    expect(result.tasks.find((task) => task.id === finishing)?.disposition).toBe('wait-for-stop');
    expect((await historyPrivateTaskInventory(db.manager, operationId, randomUUID())).tasks).toEqual([]);
    expect(result.nextAfterId).toBeNull();
    await db.query('CREATE TABLE context_snapshot_entity (id TEXT, taskId TEXT, context TEXT, bodyDigest TEXT, byteLength INTEGER)');
    await db.query('CREATE TABLE context_snapshot_body_entity (digest TEXT, content TEXT)');
    await db.query('CREATE TABLE context_checkpoint_entity (contextSnapshotId TEXT)');
    const digest = 'a'.repeat(64);
    await db.query('INSERT INTO context_snapshot_body_entity VALUES (?,?)', [digest, 'shared synthetic payload']);
    for (const [id, task] of [
      ['purge', terminal],
      ['checkpoint', terminal],
      ['active', active],
      ['foreign', randomUUID()],
    ]) {
      await db.query('INSERT INTO context_snapshot_entity VALUES (?,?,?,?,?)', [id, task, null, digest, 24]);
    }
    await db.query('INSERT INTO context_checkpoint_entity VALUES (?)', ['checkpoint']);
    await db.query("UPDATE curation_batch_entity SET state = 'completed'");
    expect((await historyPrivateTaskInventory(db.manager, operationId, principalId)).tasks.every((task) => task.disposition === 'wait-for-revocation')).toBe(
      true,
    );
    expect((await runSerializedTransaction(db, (manager) => purgeHistoryTaskSnapshots(manager, operationId, principalId))).purged).toBe(0);
    await db.query(`CREATE TABLE message_entity (id TEXT, taskId TEXT, content TEXT, input TEXT, output TEXT,
      streamParts TEXT, providerMetadata TEXT, providerOptions TEXT, usage TEXT, finishReason TEXT,
      contextExcluded INTEGER, contextExclusionReason TEXT, contextExcludedAt TEXT)`);
    for (const [id, task] of [
      ['owned-message', terminal],
      ['active-message', active],
      ['foreign-message', randomUUID()],
    ]) {
      await db.query('INSERT INTO message_entity (id, taskId, content, input, streamParts) VALUES (?,?,?,?,?)', [
        id,
        task,
        JSON.stringify('private synthetic text'),
        'private prompt',
        '[{"text":"private stream"}]',
      ]);
    }
    const purgeMessages = () => runSerializedTransaction(db, (manager) => purgeHistoryTaskMessages(manager, operationId, principalId));
    await db.query("UPDATE curation_batch_entity SET state = 'cancelled'");
    expect((await purgeMessages()).purged).toBe(1);
    const [clearedMessage] = await db.query("SELECT * FROM message_entity WHERE id = 'owned-message'");
    expect(JSON.parse(clearedMessage.content)).toBe('');
    expect(clearedMessage.input).toBeNull();
    expect(clearedMessage.streamParts).toBeNull();
    expect(clearedMessage.contextExcluded).toBe(1);
    expect((await db.query("SELECT content FROM message_entity WHERE id = 'foreign-message'"))[0].content).toContain('private synthetic');
    expect((await db.query("SELECT content FROM message_entity WHERE id = 'active-message'"))[0].content).toContain('private synthetic');
    expect((await purgeMessages()).purged).toBe(0);
    for (const column of ['input', 'output', 'attachments', 'context', 'agentFinalReport', 'stepExecutions', 'terminalOutcome']) {
      await db.query(`ALTER TABLE task_entity ADD COLUMN ${column} TEXT`);
    }
    await db.query('UPDATE task_entity SET input = ?, output = ?', ['private prompt', 'private output']);
    const cleanTasks = () => runSerializedTransaction(db, (manager) => purgeHistoryTaskPayloads(manager, operationId, principalId));
    expect((await cleanTasks()).purged).toBe(1);
    const [cleanedTask] = await db.query('SELECT * FROM task_entity WHERE id = ?', [terminal]);
    expect(cleanedTask.input).toBe('');
    expect(cleanedTask.output).toBeNull();
    expect(JSON.parse(cleanedTask.triggerExecution).curation).toEqual(authority);
    expect((await db.query('SELECT input FROM task_entity WHERE id = ?', [active]))[0].input).toBe('private prompt');
    expect((await cleanTasks()).purged).toBe(0);
    await db.query("UPDATE curation_batch_entity SET state = 'cancelled'");
    const purge = await runSerializedTransaction(db, (manager) => purgeHistoryTaskSnapshots(manager, operationId, principalId));
    expect(purge.purged).toBe(1);
    expect(purge.remainingSnapshots).toBe(1);
    expect(purge.waitingTasks).toBe(2);
    const [cleared] = await db.query('SELECT * FROM context_snapshot_entity WHERE id = ?', ['purge']);
    expect(cleared.bodyDigest).toBeNull();
    expect(JSON.parse(cleared.context).purged).toBe(true);
    expect((await db.query('SELECT * FROM context_snapshot_body_entity')).length).toBe(1);
    expect((await runSerializedTransaction(db, (manager) => purgeHistoryTaskSnapshots(manager, operationId, principalId))).purged).toBe(0);
    for (let index = 0; index < 101; index++) await add('failed', null, authority);
    const first = await historyPrivateTaskInventory(db.manager, operationId, principalId);
    const second = await historyPrivateTaskInventory(db.manager, operationId, principalId, first.nextAfterId!);
    expect(first.tasks).toHaveLength(100);
    expect(second.tasks).toHaveLength(4);
    expect(new Set([...first.tasks, ...second.tasks].map((task) => task.id)).size).toBe(104);
    expect(second.nextAfterId).toBeNull();
  } finally {
    await db.destroy();
  }
});
