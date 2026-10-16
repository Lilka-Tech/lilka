#!/usr/bin/env bun
/**
 * Smoke: System One stub + HookDecisionEvaluation wire format.
 * Run alongside `node test/e2e/lilka/hooks/systemone-stub-server.mjs` or real Laya on :1235.
 */
const healthUrl = 'http://127.0.0.1:1235/health';
const systemoneUrl = 'http://127.0.0.1:1235/v1/systemone';

const health = await fetch(healthUrl).catch(() => null);
if (!health?.ok) {
  console.error('[system-one-smoke] no server at', healthUrl);
  process.exit(1);
}

const response = await fetch(systemoneUrl, {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: 'Bearer smoke-key' },
  body: JSON.stringify({
    model: 'laya-typed-decisions',
    state: 'user_message_before hook smoke',
    questions: {
      run_gate: { type: 'noul', instructions: 'Should the hook run?', criteria: { true: 'Yes', false: 'No' } },
    },
  }),
});
if (!response.ok) {
  console.error('[system-one-smoke] systemone HTTP', response.status, await response.text());
  process.exit(1);
}
const body = await response.json();
const noul = body?.answers?.run_gate?.noul;
if (typeof noul !== 'number') {
  console.error('[system-one-smoke] unexpected body', body);
  process.exit(1);
}
console.log('[system-one-smoke] ok noul=', noul);
