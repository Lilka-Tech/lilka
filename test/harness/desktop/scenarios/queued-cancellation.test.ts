import { expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import path from 'node:path';
import { startModelFixture } from '../fixtures/model-http';
import { QUEUED_CANCEL_TEXT, assertQueuedCancellationDatabaseOracle, queuedCancellationModelScenario } from './queued-cancellation.mjs';

const request = (fixture: any, text: string) =>
  fetch(`${fixture.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'fixture-model', stream: true, messages: [{ role: 'user', content: text }] }),
  });

test('SC22 strict fixture has exactly one held A request and no B response script', async () => {
  const fixture = await startModelFixture({ scenario: queuedCancellationModelScenario() });
  try {
    const response = await request(fixture, QUEUED_CANCEL_TEXT.a);
    const reading = response.text();
    await fixture.waitForEvent((event) => event.type === 'barrier' && event.detail === QUEUED_CANCEL_TEXT.barrier);
    expect(fixture.events.filter((event) => event.type === 'accepted')).toHaveLength(1);
    expect(fixture.events.some((event) => event.type === 'completed')).toBe(false);
    fixture.releaseBarrier(QUEUED_CANCEL_TEXT.barrier);
    const body = await reading;
    expect(response.status).toBe(200);
    expect(body).toContain(QUEUED_CANCEL_TEXT.prefix);
    expect(body).toContain('QUEUED_CANCEL_A_COMPLETED');
    expect(body).not.toContain(QUEUED_CANCEL_TEXT.b);
    fixture.assertComplete();
  } finally {
    await fixture.close();
  }
});

test('SC22 fixture rejects any queued B dispatch after A capacity release, never silently accepting an extra request', async () => {
  const fixture = await startModelFixture({ scenario: queuedCancellationModelScenario() });
  try {
    const response = await request(fixture, QUEUED_CANCEL_TEXT.a);
    const reading = response.text();
    await fixture.waitForEvent((event) => event.type === 'barrier');
    fixture.releaseBarrier(QUEUED_CANCEL_TEXT.barrier);
    await reading;
    expect((await request(fixture, QUEUED_CANCEL_TEXT.b)).status).toBe(409);
    expect(() => fixture.assertComplete()).toThrow('FIXTURE_UNEXPECTED_REQUESTS');
  } finally {
    await fixture.close();
  }
});

for (const correlation of ['generation-run', 'conversation'] as const) {
  test(`SC22 SQLite oracle proves queued → cancelled before dispatch with actual ${correlation} scope correlation`, async () => {
    if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw new Error('H01_REQUIRED');
    const database = path.join(process.env.LILKA_DATA_DIR, `queued-cancel-${correlation}.sqlite`);
    const db = new Database(database);
    db.exec(
      'CREATE TABLE conversation_generation_run_entity(id TEXT,conversationId TEXT,status TEXT); CREATE TABLE execution_admission_state(requestId TEXT,teamId TEXT,providerId TEXT,state TEXT); CREATE TABLE message_entity(id TEXT,conversationId TEXT,role TEXT,content TEXT,lifecycleStatus TEXT,generationRunId TEXT); CREATE TABLE execution_trace_entity(id TEXT,generationRunId TEXT,conversationId TEXT); CREATE TABLE execution_model_call_entity(id TEXT,executionId TEXT,status TEXT,sentAt TEXT)',
    );
    db.exec("INSERT INTO conversation_generation_run_entity VALUES ('run-a','chat-a','running'),('run-b','chat-b','running')");
    db.query('INSERT INTO execution_admission_state VALUES (?,?,?,?),(?,?,?,?)').run(
      'request-a',
      correlation === 'generation-run' ? 'run-a' : 'chat-a',
      'provider',
      'running',
      'request-b',
      correlation === 'generation-run' ? 'run-b' : 'chat-b',
      'provider',
      'queued',
    );
    const message = (id: string, chat: string, role: string, content: string, status: string, run: string) =>
      db.query('INSERT INTO message_entity VALUES (?,?,?,?,?,?)').run(id, chat, role, JSON.stringify(content), status, run);
    message('user-a', 'chat-a', 'user', QUEUED_CANCEL_TEXT.a, 'completed', 'run-a');
    message('user-b', 'chat-b', 'user', QUEUED_CANCEL_TEXT.b, 'completed', 'run-b');
    db.exec(
      "INSERT INTO execution_trace_entity VALUES ('trace-b','run-b','chat-b'); INSERT INTO execution_model_call_entity VALUES ('call-b','trace-b','prepared',NULL)",
    );
    const identity = { conversationA: 'chat-a', conversationB: 'chat-b', providerId: 'provider' };
    try {
      const queued = await assertQueuedCancellationDatabaseOracle(database, { ...identity, phase: 'queued' });
      expect(queued.correlation).toBe(correlation);
      expect(queued.requestB).toBe('request-b');
      db.exec("UPDATE execution_admission_state SET state='running' WHERE requestId='request-b'");
      await expect(assertQueuedCancellationDatabaseOracle(database, { ...identity, phase: 'queued' })).rejects.toThrow('QUEUED_CANCEL_B_NOT_QUEUED');
      db.exec(
        "UPDATE execution_admission_state SET state='cancelled' WHERE requestId='request-b'; UPDATE conversation_generation_run_entity SET status='cancelled' WHERE id='run-b'; UPDATE execution_model_call_entity SET status='cancelled' WHERE id='call-b'",
      );
      message('assistant-b', 'chat-b', 'assistant', 'Cancelled before dispatch', 'cancelled', 'run-b');
      expect((await assertQueuedCancellationDatabaseOracle(database, { ...identity, phase: 'cancelled', requestB: queued.requestB })).runB).toBe('run-b');
      db.exec("UPDATE execution_model_call_entity SET sentAt='2026-10-21T00:00:00Z' WHERE id='call-b'");
      await expect(assertQueuedCancellationDatabaseOracle(database, { ...identity, phase: 'cancelled' })).rejects.toThrow('QUEUED_CANCEL_B_PROVIDER_WAS_SENT');
      db.exec(
        "UPDATE execution_model_call_entity SET sentAt=NULL WHERE id='call-b'; UPDATE execution_admission_state SET state='suspended' WHERE requestId='request-a'; UPDATE conversation_generation_run_entity SET status='completed' WHERE id='run-a'",
      );
      message('assistant-a', 'chat-a', 'assistant', QUEUED_CANCEL_TEXT.prefix + QUEUED_CANCEL_TEXT.final, 'completed', 'run-a');
      const finished = await assertQueuedCancellationDatabaseOracle(database, { ...identity, phase: 'finished', requestB: queued.requestB });
      expect(finished.messages).toHaveLength(4);
      await expect(assertQueuedCancellationDatabaseOracle(database, { ...identity, phase: 'finished', requestB: 'different-request' })).rejects.toThrow(
        'QUEUED_CANCEL_REQUEST_ID_CHANGED',
      );
      db.query('UPDATE message_entity SET generationRunId=? WHERE id=?').run('other-run', 'assistant-b');
      await expect(assertQueuedCancellationDatabaseOracle(database, { ...identity, phase: 'finished' })).rejects.toThrow('QUEUED_CANCEL_B_OUTCOME_NOT_DURABLE');
    } finally {
      db.close();
    }
  });
}
