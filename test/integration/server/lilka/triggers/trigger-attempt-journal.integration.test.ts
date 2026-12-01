import { afterAll, beforeAll, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { TriggerRepository } from '@/server/lilka/triggers/domain/repositories/trigger.repository';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { LILKA_SQLITE_ENTITIES } from '../../../../shared/lilka-sqlite-test-db';

let db: DataSource;
let repository: TriggerRepository;
const projectId = randomUUID();
const trigger = { id: randomUUID(), projectId, type: TriggerType.CRON, conversationId: null } as TriggerEntity;
const logger = { info() {}, debug() {} } as never;
beforeAll(async () => {
  db = await new DataSource({ type: 'sqlite', database: ':memory:', synchronize: true, entities: [LILKA_SQLITE_ENTITIES] }).initialize();
  repository = new TriggerRepository(logger, db.getRepository(TriggerEntity));
});
afterAll(() => db.destroy());
test('durably records an attempt that fails before a task exists, without persisting secret-bearing error messages', async () => {
  const id = randomUUID();
  const fired = new Date('2026-10-17T12:00:00.000Z');
  await repository.beginAttempt(id, trigger, fired);
  await repository.finishAttempt(id, 'failed', { errorCode: 'TRIGGER_TARGET_OUT_OF_SCOPE' });
  const restartedRepository = new TriggerRepository(logger, db.getRepository(TriggerEntity));
  expect(await restartedRepository.executionObservation(trigger.id, projectId)).toMatchObject({
    lastAttemptAt: fired.toISOString(),
    lastTaskId: null,
    lastTaskStatus: 'failed',
    lastErrorCode: 'TRIGGER_TARGET_OUT_OF_SCOPE',
  });
  expect((await restartedRepository.executionObservation(trigger.id, randomUUID())).lastAttemptAt).toBeNull();
  await repository.finishAttempt(id, 'completed_without_task');
  expect((await repository.executionObservation(trigger.id, projectId)).lastTaskStatus).toBe('failed');
});
test('keeps concurrent attempt identities independent and records conversation run references', async () => {
  const first = randomUUID(),
    second = randomUUID();
  const conversationId = randomUUID(),
    runId = randomUUID();
  await Promise.all([
    repository.beginAttempt(first, trigger, new Date('2026-10-17T13:00:00Z')),
    repository.beginAttempt(second, { ...trigger, conversationId }, new Date('2026-10-17T13:01:00Z')),
  ]);
  await repository.finishAttempt(second, 'resumed', { runId });
  await repository.finishAttempt(first, 'failed', { errorCode: 'TASK_CREATION_FAILED' });
  expect(await repository.executionObservation(trigger.id, projectId)).toMatchObject({
    lastAttemptAt: '2026-10-17T13:01:00.000Z',
    lastTaskStatus: 'resumed',
    lastRunId: runId,
    lastConversationId: conversationId,
  });
});

test('records a personal history cron with no project and migrates a prior non-null journal without losing rows', async () => {
  await db.query('DROP TABLE trigger_attempt_journal');
  await db.query(
    'CREATE TABLE trigger_attempt_journal (id TEXT PRIMARY KEY,triggerId TEXT NOT NULL,projectId TEXT NOT NULL,firedAt TEXT NOT NULL,outcome TEXT NOT NULL,taskId TEXT,runId TEXT,conversationId TEXT,errorCode TEXT)',
  );
  const oldId = randomUUID();
  await db.query('INSERT INTO trigger_attempt_journal(id,triggerId,projectId,firedAt,outcome) VALUES(?,?,?,?,?)', [
    oldId,
    trigger.id,
    projectId,
    '2026-10-17T10:00:00Z',
    'failed',
  ]);
  const personal = { ...trigger, id: randomUUID(), projectId: null, historySettingId: randomUUID() } as TriggerEntity;
  const id = randomUUID();
  await repository.beginAttempt(id, personal, new Date());
  await repository.finishAttempt(id, 'completed_without_task');
  expect((await db.query('SELECT * FROM trigger_attempt_journal WHERE id=?', [id]))[0]).toMatchObject({ projectId: null, outcome: 'completed_without_task' });
  expect((await db.query('SELECT * FROM trigger_attempt_journal WHERE id=?', [oldId]))[0].outcome).toBe('failed');
});
