import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { startModelFixture } from '../fixtures/model-http';
import { assertWorkflowBranchSql, assertWorkflowCancellationSql, workflowBranchScript } from './workflow-branches.mjs';

test('SC36 actual HTTP fixture routes declared LEFT/RIGHT independently, cancel before handoff admits no later request', async () => {
  const scenario = workflowBranchScript({ secondStepId: 'left', rightStepId: 'right', finalStepId: 'final' }),
    fixture = await startModelFixture({ scenario });
  try {
    for (const branch of ['LEFT', 'RIGHT']) {
      for (const turn of scenario.turns.filter((row) => row.id === `choose-${branch}` || row.id === `finish-${branch}`)) {
        const response = await fetch(`${fixture.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            model: turn.expect.model,
            stream: true,
            messages: [{ role: 'user', content: `CHOOSE_${branch}_ONLY BRANCH_CHOICE_${branch}` }],
          }),
        });
        expect(response.ok).toBe(true);
        const wire = await response.text();
        expect(wire).toContain(turn.id.startsWith('choose') ? (branch === 'LEFT' ? 'left' : 'right') : 'final');
      }
    }
    const abort = new AbortController();
    const request = fetch(`${fixture.baseUrl}/chat/completions`, {
      method: 'POST',
      signal: abort.signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'fixture-model', stream: true, messages: [{ role: 'user', content: 'CANCEL_BRANCH_BEFORE_HANDOFF' }] }),
    })
      .then((response) => response.text())
      .catch(() => undefined);
    await fixture.waitForEvent((event) => event.type === 'barrier' && event.detail === 'branch-cancel-before-handoff');
    abort.abort();
    await request;
    await fixture.waitForEvent((event) => event.type === 'cancelled');
    fixture.assertComplete();
    expect(fixture.events.filter((event) => event.type === 'accepted')).toHaveLength(5);
  } finally {
    await fixture.close();
  }
});
test('SC36 file SQLite oracle rejects forbidden branch, duplicate assistant and nonterminal cancellation admission', async () => {
  if (!process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const filename = join(process.env.LILKA_DATA_DIR, `branch-${randomUUID()}.sqlite`),
    db = new Database(filename);
  db.exec(
    'CREATE TABLE task_entity(id TEXT,status TEXT,output TEXT,stepExecutions TEXT,terminalOutcome TEXT);CREATE TABLE message_entity(id TEXT,taskId TEXT,role TEXT,stepId TEXT,content TEXT);CREATE TABLE execution_admission_state(teamId TEXT,state TEXT,providerId TEXT)',
  );
  db.query('INSERT INTO task_entity VALUES(?,?,?,?,?)').run(
    't',
    'completed',
    '[concluído] BRANCH_FINAL_LEFT',
    JSON.stringify([
      { stepId: 'first', status: 'completed' },
      { stepId: 'left', status: 'completed' },
    ]),
    '{"status":"completed"}',
  );
  db.query('INSERT INTO message_entity VALUES(?,?,?,?,?)').run('a', 't', 'assistant', 'first', '');
  db.query('INSERT INTO message_entity VALUES(?,?,?,?,?)').run('b', 't', 'assistant', 'left', '');
  for (const [id, step] of [
    ['u0', 'first'],
    ['u1', 'left'],
  ]) {
    db.query('INSERT INTO message_entity VALUES(?,?,?,?,?)').run(id, 't', 'user', step, '');
    db.query('INSERT INTO execution_admission_state VALUES(?,?,?)').run(id, 'suspended', 'provider');
  }
  const input = {
    providerId: 'provider',
    taskId: 't',
    chosenStepId: 'left',
    forbiddenStepId: 'right',
    firstStepId: 'first',
    finalStepId: 'final',
    branch: 'LEFT',
  };
  try {
    expect((await assertWorkflowBranchSql(filename, input)).status).toBe('passed');
    await expect(assertWorkflowBranchSql(filename, { ...input, providerId: 'foreign-provider' })).rejects.toThrow('PROVIDER_ADMISSION_NOT_RELEASED');
    db.query('UPDATE message_entity SET stepId=? WHERE id=?').run('right', 'b');
    await expect(assertWorkflowBranchSql(filename, input)).rejects.toThrow('EXTRA_MODEL');
    db.query('UPDATE task_entity SET status=?,terminalOutcome=?').run('cancelled', '{"status":"cancelled"}');
    db.query('INSERT INTO message_entity VALUES(?,?,?,?,?)').run('u', 't', 'user', 'first', '');
    db.query('INSERT INTO execution_admission_state VALUES(?,?,?)').run('u', 'running', 'provider');
    await expect(assertWorkflowCancellationSql(filename, 't')).rejects.toThrow('ADMISSION_RETAINED');
    db.query('UPDATE execution_admission_state SET state=?').run('cancelled');
    expect((await assertWorkflowCancellationSql(filename, 't')).status).toBe('cancelled');
  } finally {
    db.close();
  }
});
