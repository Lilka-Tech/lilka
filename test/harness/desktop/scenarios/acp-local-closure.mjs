import { nativePressureOutput } from './acp-native-pressure-payload.mjs';
export const ACP_LOCAL_CASES = [
  {
    id: 'P02-continuous',
    kind: 'stderr',
    frames: 1024,
    intervalMs: 10,
    expectedBytesBeforeMarker: 4194304,
  },
  {
    id: 'P01-reuse-ttl',
    kind: 'warm-ttl',
    ttlMs: 90000,
    sweepMs: 30000,
    watchdogMs: 150000,
  },
  { id: 'SC24-initialize-retry', kind: 'lifecycle', maxAttempts: 3 },
  {
    id: 'SC24-auth-terminal',
    kind: 'auth',
    expectedAuthCalls: 1,
    expectedPrompts: 0,
  },
  { id: 'SC24-human', kind: 'human', expectedRequests: 1, expectedAnswers: 1 },
  { id: 'SC24-cancel-backoff', kind: 'cancel', expectedPostFenceDispatch: 0 },
];
const turn = (text, steps) => ({ expectedUserMessage: text, steps });
export function makeAcpLocalScenario(kind) {
  const base = {
    version: 1,
    id: `local-${kind}`,
    watchdogMs: 60000,
    turnSelection: 'prompt-matched',
  };
  if (kind === 'fallback-unavailable')
    return {
      ...base,
      lifecycle: [{ method: 'initialize' }, { method: 'session/new' }],
      turns: [
        turn('LOCAL_FALLBACK_NONE', [
          {
            type: 'prompt-error',
            code: -32000,
            message: 'Synthetic primary executor unavailable',
          },
        ]),
      ],
    };
  if (kind === 'fallback')
    return {
      ...base,
      lifecycle: [{ method: 'initialize' }, { method: 'session/new' }],
      turns: [
        turn('LOCAL_FALLBACK', [
          {
            type: 'prompt-error',
            code: -32000,
            message: 'Synthetic primary executor unavailable',
          },
        ]),
      ],
    };
  if (kind === 'stderr')
    return {
      ...base,
      readinessProbe: { maxPrompts: 1 },
      stderrStream: { frames: 1024, intervalMs: 10 },
      turns: [
        turn('LOCAL_STDERR_ONE', [{ type: 'text', text: 'NOISY_ONE' }]),
        turn('LOCAL_STDERR_TWO', [{ type: 'text', text: 'NOISY_TWO' }]),
        turn('LOCAL_STDERR_QUIET', [{ type: 'text', text: 'QUIET_THREE' }]),
      ],
    };
  if (kind === 'warm-ttl')
    return {
      ...base,
      readinessProbe: { maxPrompts: 1 },
      lifetimeProfile: 'warm-ttl',
      watchdogMs: 150000,
      turns: [
        turn('LOCAL_REUSE_ONE', [{ type: 'text', text: 'REUSED_ONE' }]),
        turn('LOCAL_REUSE_TWO', [
          { type: 'barrier', name: 'busy-reuse' },
          { type: 'text', text: 'REUSED_TWO' },
        ]),
      ],
    };
  if (kind === 'initialize-retry')
    return {
      ...base,
      lifecycle: [
        {
          method: 'initialize',
          error: { code: -32603, message: 'initialize internal error fixture' },
        },
        {
          method: 'initialize',
          error: { code: -32603, message: 'initialize internal error fixture' },
        },
        { method: 'initialize' },
        { method: 'session/new' },
      ],
      turns: [turn('LOCAL_RETRY', [{ type: 'text', text: 'RETRY_COMPLETE_ONCE' }])],
    };
  if (kind === 'auth-terminal')
    return {
      ...base,
      auth: { methodId: 'fixture_login' },
      lifecycle: [
        { method: 'initialize' },
        {
          method: 'authenticate',
          error: { code: -32001, message: 'authentication denied fixture' },
        },
      ],
      turns: [turn('UNEXPECTED_AUTH_PROMPT', [])],
    };
  if (kind === 'human' || kind === 'human-cancel')
    return {
      ...base,
      lifecycle: [{ method: 'initialize' }, { method: 'session/new' }],
      turns: [
        turn('LOCAL_HUMAN', [
          { type: 'text', text: 'BEFORE_QUESTION' },
          {
            type: 'human-question',
            id: 'choose',
            params: {
              mode: 'form',
              message: 'Synthetic choice',
              requestedSchema: {
                type: 'object',
                properties: {
                  choice: {
                    type: 'string',
                    title: 'Continue synthetic run?',
                    enum: ['continue', 'stop'],
                  },
                },
                required: ['choice'],
              },
            },
            ...(kind === 'human-cancel'
              ? {
                  responseMode: 'cancel-and-session-cancel',
                  cancelTimeoutMs: 5000,
                  expectedResult: { action: 'cancel' },
                }
              : {
                  expectedResult: {
                    action: 'accept',
                    content: { choice: 'continue' },
                  },
                }),
          },
          { type: 'text', text: 'AFTER_QUESTION' },
        ]),
      ],
    };
  if (kind === 'setup-deadline')
    return {
      ...base,
      lifetimeProfile: 'setup-deadline',
      watchdogMs: 90000,
      lifecycle: [{ method: 'initialize', barrier: 'hold-initialize' }],
      turns: [turn('UNEXPECTED_DEADLINE_PROMPT', [])],
    };
  if (kind === 'cancel-backoff')
    return {
      ...base,
      lifecycle: [
        {
          method: 'initialize',
          error: { code: -32603, message: 'initialize internal error fixture' },
        },
      ],
      turns: [turn('LOCAL_CANCEL', [])],
    };
  throw Error('ACP_LOCAL_CASE_REQUIRED');
}
export function assertAcpLifecycle(endpoint, expected) {
  if (endpoint.oracleErrors.length) throw Error('ACP_LOCAL_ORACLE_ERRORS');
  endpoint.assertLifecycleComplete();
  const count = (method) => endpoint.events.filter((e) => e.type === 'request' && e.method === method).length;
  for (const [method, n] of Object.entries(expected)) if (count(method) !== n) throw Error(`ACP_LOCAL_METHOD_COUNT:${method}:${count(method)}:${n}`);
}
export function assertContinuousDiagnostics(samples, { expectedTotal, expectedTailMarker }) {
  if (!Array.isArray(samples) || samples.length < 3) throw Error('CONTINUOUS_STDERR_SAMPLES_REQUIRED');
  for (const sample of samples) {
    if (
      sample.retainedBytes > 65536 ||
      sample.totalBytes < sample.retainedBytes ||
      sample.discardedBytes < sample.totalBytes - sample.retainedBytes ||
      sample.discardedBytes > sample.totalBytes - sample.retainedBytes + 3 ||
      sample.text.includes('\uFFFD')
    )
      throw Error('CONTINUOUS_STDERR_CAP_OR_UTF8');
  }
  const last = samples.at(-1);
  if (last.totalBytes !== expectedTotal || !last.text.endsWith(expectedTailMarker)) throw Error('CONTINUOUS_STDERR_TAIL_OR_TOTAL');
  if (samples.at(-1).retainedBytes !== samples.at(-2).retainedBytes) throw Error('CONTINUOUS_STDERR_TAIL_NOT_AT_PLATEAU');
}

/** Backend API tier: seed IDs by normal API, no providers/repository/reducer overrides. */
export async function proveWarmReuseAndIdleExpiry({ client, scope, fixture, signal, observeOwned, now = () => performance.now() }) {
  const callsBefore = fixture.events.filter((e) => e.type === 'request' && e.method === 'initialize').length;
  const [one, two] = await Promise.all([client.acpRouter.ensureWarmSession.mutate(scope), client.acpRouter.ensureWarmSession.mutate(scope)]);
  if (one.warmSessionId !== two.warmSessionId) throw Error('WARM_CONCURRENT_REUSE_FAILED');
  if (fixture.events.filter((e) => e.type === 'request' && e.method === 'initialize').length - callsBefore !== 2) throw Error('WARM_INITIALIZE_DUPLICATED');
  await assertCompletedReadinessProbe(fixture);
  const started = now();
  let expired = false;
  while (now() - started < 125000) {
    signal?.throwIfAborted();
    const state = await client.acpRouter.heartbeatWarmSession.mutate({
      warmSessionId: one.warmSessionId,
    });
    if (!state.ok) {
      expired = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (!expired) throw Error('WARM_IDLE_REAL_TTL_DID_NOT_EXPIRE');
  const owned = await observeOwned();
  return {
    status: 'passed',
    tier: 'packaged-backend-normal-api',
    warmSessionId: one.warmSessionId,
    elapsedMs: now() - started,
    ownedAfterExpiry: owned,
    uiScope: 'Backend TTL scope; explicit UI discovery is verified separately in the same campaign.',
  };
}

export async function proveWarmFingerprintInvalidation({ client, scope, fixture }) {
  const before = await client.acpRouter.ensureWarmSession.mutate(scope);
  const readyBefore = fixture.events.filter((e) => e.type === 'ready' && e.role === 'agent').map((e) => e.pid);
  await client.agentRouter.updateAgent.mutate({
    id: scope.agentId,
    systemPrompt: 'Synthetic revised ACP instructions; fingerprint must change.',
  });
  const after = await client.acpRouter.ensureWarmSession.mutate(scope);
  await assertCompletedReadinessProbe(fixture);
  if (before.warmSessionId === after.warmSessionId) throw Error('WARM_FINGERPRINT_REUSED_OLD_ID');
  const readyAfter = fixture.events.filter((e) => e.type === 'ready' && e.role === 'agent').map((e) => e.pid);
  if (readyAfter.length !== readyBefore.length + 1) throw Error('WARM_FINGERPRINT_SPAWN_COUNT');
  return {
    tier: 'packaged-backend-normal-api',
    before: before.warmSessionId,
    after: after.warmSessionId,
    oldPid: readyBefore.at(-1),
    newPid: readyAfter.at(-1),
    requiresExitConfirmation: true,
  };
}

/** Provider-native ACP events only; these never invoke 2000 Lilka tools/effects. */
export function makeAcpNativePressureScenario({ profile = 'required-4k' } = {}) {
  const steps = [
    { type: 'reasoning', text: 'PRIVATE_PRESSURE_THINK_π🙂漢字' },
    { type: 'text', text: 'PRESSURE_ACP_PREFIX' },
    { type: 'barrier', name: 'initialprefixcommitted' },
  ];
  for (let i = 0; i < 2000; i++) {
    const id = `pressure-native-${String(i).padStart(4, '0')}`;
    steps.push({
      type: 'tool',
      id,
      title: `pressure native ${i}`,
      kind: 'read',
      input: { fixture: 'pressure-native', index: i },
    });
    steps.push({
      type: 'tool-update',
      id,
      title: `pressure native ${i}`,
      kind: 'read',
      status: 'completed',
      output: nativePressureOutput(i, { profile }),
    });
  }
  steps.push({ type: 'barrier', name: 'after-burst' }, { type: 'text', text: 'PRESSURE_ACP_FINAL' });
  return {
    version: 1,
    id: `native-pressure-2000-${profile}`,
    watchdogMs: 600000,
    lifetimeProfile: 'native-pressure-replay',
    turnSelection: 'prompt-matched',
    turns: [{ expectedUserMessage: 'PRESSURE_ACP_RUN', steps }],
  };
}

/** Explicit readiness inference is disposable, never a business-script turn. */
export function acpBusinessPids(fixture) {
  const probes = new Set((fixture.probeSequence ?? []).map((e) => e.pid));
  return [...fixture.owned.keys()].filter((pid) => !probes.has(pid));
}
export async function assertCompletedReadinessProbe(fixture) {
  const probes = fixture.probeSequence ?? [];
  if (probes.length !== 1 || fixture.oracleErrors.length) throw Error('ACP_EXACT_READINESS_PROBE_COUNT');
  const pid = probes[0].pid;
  await fixture.waitForEvent((e) => e.type === 'exit' && e.pid === pid && e.nonce === fixture.nonce && e.code === 0, 10000);
  const lifecycle = fixture.lifecycleSequence.filter((e) => e.pid === pid).map((e) => e.method);
  if (
    JSON.stringify(lifecycle) !== JSON.stringify(['initialize', 'session/new']) ||
    fixture.events.filter((e) => e.pid === pid && e.type === 'readiness-probe-complete').length !== 1 ||
    !fixture.events.some((e) => e.pid === pid && e.type === 'exit' && e.code === 0) ||
    fixture.acceptedSequence.some((e) => e.pid === pid)
  )
    throw Error('ACP_READINESS_PROBE_NOT_DISPOSABLE');
  return {
    pid,
    prompt: 'Connection test. Reply only OK. Do not inspect files or run commands.',
    inferenceLane: 'explicit-readiness-not-business',
    initialize: 1,
    sessionNew: 1,
    prompts: 1,
    exitObserved: true,
  };
}
