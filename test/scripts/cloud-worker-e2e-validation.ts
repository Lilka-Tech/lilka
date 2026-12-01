/** Live isolated fixture only: signed fixture principal, public HTTPS API, PG proof. Never prints credentials. */
import 'reflect-metadata';
import { strict as assert } from 'node:assert';
import { chmod } from 'node:fs/promises';
import { DataSource } from 'typeorm';
import { ApiAccessTokenService } from '@/server/api/auth/domain/services/api-access-token.service';

const directory = process.env.CLOUD_FIXTURE_OUTPUT ?? '/validation';
const provision = await Bun.file(`${directory}/provision.json`).json();
const plan = await Bun.file(`${directory}/fixture-plan.json`).json();
if (provision.fixture !== true || plan.fixture !== true || provision.tenantId !== plan.tenantId || provision.projectId !== plan.projectId)
  throw Error('Isolated fixture identity mismatch');
const token = await new ApiAccessTokenService({
  warn: () => {},
} as any).signAccessToken({
  sub: provision.externalIdentity,
  name: 'Isolated QA',
  email: `${provision.externalIdentity}@example.invalid`,
});
const headers = {
  authorization: `Bearer ${token}`,
  'x-lilka-tenant-id': plan.tenantId,
  'content-type': 'application/json',
};
const origin = process.env.CLOUD_FIXTURE_API_ORIGIN ?? 'https://api.lilka.tech';
const apiOrigin = new URL(origin);
if (
  apiOrigin.username ||
  apiOrigin.password ||
  (apiOrigin.protocol !== 'https:' && !(apiOrigin.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(apiOrigin.hostname)))
)
  throw Error('Fixture API origin must be HTTPS or explicit local loopback');
let idempotencyKey: string;
async function http(path: string, method = 'GET', body?: unknown) {
  const response = await fetch(`${origin}/v1/cloud/${path}`, {
    method,
    headers: { ...headers, 'idempotency-key': idempotencyKey },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw Error(`Fixture HTTP ${method} ${path} status ${response.status}`);
  return response.json() as Promise<any>;
}
const label = process.env.CLOUD_FIXTURE_RUN_LABEL ?? 'primary';
if (!/^[a-z][a-z0-9-]{0,39}$/.test(label)) throw Error('Invalid fixture run label');
const expected = process.env.CLOUD_FIXTURE_EXPECTED_STATUS ?? 'succeeded';
if (!['succeeded', 'failed', 'cancelled'].includes(expected)) throw Error('Unsupported expected terminal status');
const cancelAfterCreate = process.env.CLOUD_FIXTURE_CANCEL_AFTER_CREATE === 'true';
const cancelAfterRunning = process.env.CLOUD_FIXTURE_CANCEL_AFTER_RUNNING === 'true';
if (cancelAfterRunning && expected !== 'cancelled') throw Error('Running cancellation fixture must expect cancelled');
if (cancelAfterCreate && expected !== 'cancelled') throw Error('Cancellation fixture must expect cancelled');
const sentinel = `${directory}/e2e-run-${label}.json`;
idempotencyKey = `qa-live:${plan.ids.deployment}:${label}`;
let stored = await Bun.file(sentinel)
  .json()
  .catch(() => null);
if (stored && stored.deploymentId !== plan.ids.deployment) throw Error('Run sentinel belongs to another fixture');
if (!stored) {
  const result = await http(`agencies/${plan.ids.agency}/runs`, 'POST', {
    projectId: plan.projectId,
    payload: { instruction: plan.marker, fixture: true },
  });
  assert.match(result.run.id, /^[a-f0-9-]{36}$/i);
  stored = {
    fixture: true,
    deploymentId: plan.ids.deployment,
    runId: result.run.id,
    taskId: result.cloudTask?.id,
  };
  await Bun.write(sentinel, JSON.stringify(stored));
  await chmod(sentinel, 0o600);
}
const runId = stored.runId;
if (cancelAfterCreate) {
  const current = await http(`runs/${runId}`);
  if (!['cancelled', 'succeeded', 'failed', 'timed_out'].includes(current.status)) await http(`runs/${runId}/cancel`, 'POST', {});
}
if (cancelAfterRunning) {
  const until = Date.now() + 20000;
  let observed = false;
  while (Date.now() < until) {
    const current = await http(`runs/${runId}`);
    if (current.status === 'running') {
      observed = true;
      break;
    }
    if (['succeeded', 'failed', 'cancelled', 'timed_out'].includes(current.status)) break;
    await Bun.sleep(20);
  }
  assert.ok(observed, 'Run must actually reach running before cancellation');
  await http(`runs/${runId}/cancel`, 'POST', {});
}
let run: any;
const deadline = Date.now() + 120000;
do {
  run = await http(`runs/${runId}`);
  if (['succeeded', 'failed', 'cancelled', 'timed_out'].includes(run.status)) break;
  await Bun.sleep(1000);
} while (Date.now() < deadline);
const [events, artifacts, details] = await Promise.all([http(`runs/${runId}/events`), http(`runs/${runId}/artifacts`), http(`runs/${runId}/details`)]);
// Persist full diagnostic readback privately; never print artifact signed URLs or raw provider payloads.
await Bun.write(`${directory}/e2e-http-${label}.private.json`, JSON.stringify({ run, events, artifacts, details }));
await chmod(`${directory}/e2e-http-${label}.private.json`, 0o600);
const db = await new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : false,
}).initialize();
try {
  const tasks = await db.query('SELECT id,status,output FROM cloud_task WHERE "cloudRunId"=$1 AND "tenantId"=$2', [runId, plan.tenantId]);
  const attempts = await db.query('SELECT id,status,usage,"errorCode" FROM cloud_run_attempt WHERE "runId"=$1 ORDER BY number', [runId]);
  const sessions = await db.query('SELECT id,status FROM cloud_harness_session WHERE "runId"=$1', [runId]);
  const checkpoints = await db.query(
    'SELECT c.id,c."stepId" FROM cloud_harness_checkpoint c JOIN cloud_harness_session s ON s.id=c."sessionId" WHERE s."runId"=$1',
    [runId],
  );
  const usage = await db.query('SELECT metric,quantity FROM billing_usage_event WHERE "runId"=$1 AND "tenantId"=$2', [runId, plan.tenantId]);
  const reservations = await db.query('SELECT status,"releasedAt" FROM billing_quota_reservation WHERE "tenantId"=$1 AND "idempotencyKey"=$2', [
    plan.tenantId,
    idempotencyKey,
  ]);
  const evidence = {
    fixture: true,
    runId,
    status: run.status,
    eventsCount: Array.isArray(events) ? events.length : events.items?.length,
    artifactsCount: Array.isArray(artifacts) ? artifacts.length : artifacts.items?.length,
    taskStatus: tasks[0]?.status,
    attempts: attempts.map((x: any) => ({
      status: x.status,
      usage: x.usage,
      errorCode: x.errorCode,
    })),
    sessions: sessions.map((x: any) => ({ status: x.status })),
    checkpointCount: checkpoints.length,
    usage,
    reservations,
  };
  await Bun.write(`${directory}/e2e-evidence-${label}.json`, JSON.stringify(evidence, null, 2));
  await chmod(`${directory}/e2e-evidence-${label}.json`, 0o600);
  console.log(JSON.stringify(evidence));
  assert.equal(run.status, expected);
  assert.equal(tasks[0]?.status, expected === 'succeeded' ? 'completed' : expected);
  if (cancelAfterRunning) assert.ok(attempts.length > 0, 'Running cancellation needs a real attempt');
  assert.ok(reservations.length > 0 && reservations.every((x: any) => x.status === 'released' && x.releasedAt));
  if (expected === 'succeeded') {
    assert.equal(attempts.length, 1);
    assert.ok(checkpoints.length > 0);
    assert.equal(sessions.length, 1);
    assert.ok(usage.some((x: any) => x.metric === 'compute_ms' && Number(x.quantity) > 0));
    assert.ok(
      JSON.stringify({
        outcome: run.outcome,
        output: tasks[0]?.output,
      }).includes(plan.marker),
      'Expected deterministic marker absent',
    );
  } else if (expected === 'failed') {
    assert.ok(attempts.length > 0 && attempts.every((x: any) => x.status === 'failed'), 'Expected real failed attempt evidence');
  } else if (cancelAfterCreate) {
    assert.equal(attempts.length, 0, 'Queued cancellation unexpectedly executed an attempt');
    assert.equal(sessions.length, 0, 'Queued cancellation unexpectedly started a session');
  }
} finally {
  await db.destroy();
}
