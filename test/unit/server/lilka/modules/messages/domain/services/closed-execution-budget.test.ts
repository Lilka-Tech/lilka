import { expect, it } from 'bun:test';
import { ClosedAgentExecutorService } from '@/server/lilka/messages/domain/services/resumable-agent-executor.service';

const proposal = {
  id: 'proposal:tool:read',
  capability: { kind: 'tool', id: 'tool:read' },
  operation: 'read',
  description: 'read',
  inputSchemaHash: 'schema',
  resolvedArguments: {},
  unresolvedSlots: [],
  effect: 'read',
  requiresConfirmation: false,
  provenance: {
    stateVersion: 's1',
    catalogKey: 'tool:read',
    schemaVersion: 'schema',
    origin: 'internal',
  },
} as const;

async function run(overrides: Record<string, unknown> = {}) {
  let decisions = 0;
  return new ClosedAgentExecutorService().execute({
    runId: 'run-1',
    effectivePolicyHash: 'policy',
    signal: new AbortController().signal,
    limits: { maxSteps: 5, maxEffects: 2, maxNoProgress: 1, timeoutMs: 1000 },
    buildStep: async () => ({
      proposals: [proposal],
      capabilitySetHash: 'caps',
    }),
    decide: async () =>
      ++decisions === 1
        ? {
            action: 'execute' as const,
            proposalId: proposal.id,
            decision: { kind: 'choice', selectedId: proposal.id },
          }
        : { action: 'done' as const },
    resolveArguments: async () => ({ arguments: {} }),
    guardEffect: async () => ({ allowed: true as const, fingerprint: 'fp-1' }),
    executeEffect: async () => ({
      ok: true,
      value: { tickets: 2 },
      evidence: ['jira:1'],
    }),
    ...overrides,
  } as any);
}

import {
  CLOSED_EXECUTION_LIMITS,
  closedStateBytes,
  retainClosedRunState,
  releaseClosedRunState,
} from '@/server/lilka/messages/domain/services/closed-execution-budget';
import { desktopStreamBudget } from '@/server/lilka/messages/domain/services/stream-resource-budget';
it('caps closed loop configuration before effects and rejects oversized resumed trace before cloning', async () => {
  for (const field of ['maxSteps', 'maxEffects', 'maxNoProgress']) {
    const result = await run({
      limits: { maxSteps: 5, maxEffects: 2, maxNoProgress: 1, timeoutMs: 1000, [field]: 257 },
      executeEffect: () => {
        throw Error('must not execute');
      },
    });
    expect(result.status).toBe('failed');
    expect(result.stopReason).toBe('CLOSED_EXECUTION_LIMIT_EXCEEDED');
  }
  const result = await run({
    initialState: {
      steps: 0,
      effects: 0,
      observations: [],
      completedEffectFingerprints: [],
      trace: [{ kind: 'stop', durationMs: 0, sequence: 1, outcome: 'x'.repeat(1024 * 1024) }],
    },
  });
  expect(result.stopReason).toBe('CLOSED_EXECUTION_CAPACITY_EXCEEDED');
  expect(result.trace).toEqual([]);
});
it('oversized error is an explicit bounded diagnostic with original byte count and digest', async () => {
  const huge = 'x'.repeat(1024 * 1024);
  const result = await run({
    decide: async () => {
      throw Error(huge);
    },
  });
  expect(result.status).toBe('failed');
  expect(result.stopReason).toContain('CLOSED_DIAGNOSTIC_OVERSIZE originalBytes=1048576 sha256=');
  expect(result.trace.at(-1)?.outcome).toContain('contentOmitted=true');
  expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThan(4096);
});
it('bounds invocation fanout before further effects and releases aggregate execution budget', async () => {
  const before = desktopStreamBudget.snapshot().usedBytes;
  let effects = 0;
  const result = await run({
    decide: async () => ({
      action: 'execute',
      proposalId: proposal.id,
      invocations: Array.from({ length: 17 }, () => ({ kind: 'decision', durationMs: 0, outcome: 'requested' })),
    }),
    executeEffect: async () => {
      effects++;
      return { ok: true, value: 'unused' };
    },
  });
  expect(result.stopReason).toBe('CLOSED_EXECUTION_CAPACITY_EXCEEDED');
  expect(effects).toBe(0);
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(before);
});
it('accepted oversized effect fails explicitly, preserves its fingerprint and dispatches no next effect', async () => {
  let effects = 0;
  const result = await run({
    executeEffect: async () => {
      effects++;
      return { ok: true, value: 'x'.repeat(1024 * 1024) };
    },
  });
  expect(result.stopReason).toBe('CLOSED_EXECUTION_CAPACITY_EXCEEDED');
  expect(effects).toBe(1);
  expect(result.completedEffectFingerprints).toEqual(['fp-1']);
  expect(result.trace.some((entry) => entry.kind === 'effect')).toBe(true);
  expect(result.failedOperation?.operation).toBe('read');
});
it('retains shared closed state once per owner until explicit lifecycle release', () => {
  const before = desktopStreamBudget.snapshot().usedBytes,
    owner = {},
    trace = [{ outcome: 'ok' }];
  retainClosedRunState(owner, [trace, { trace }]);
  const first = desktopStreamBudget.snapshot().usedBytes;
  expect(first).toBeGreaterThan(before);
  retainClosedRunState(owner, [trace, { trace }]);
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(first);
  expect(closedStateBytes([trace, { trace }])).toBeLessThan(closedStateBytes([trace, { trace: structuredClone(trace) }]));
  releaseClosedRunState(owner);
  releaseClosedRunState(owner);
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(before);
  expect(CLOSED_EXECUTION_LIMITS.stateBytes).toBe(1024 * 1024);
});

it('transfers already charged result into lifecycle owner without releasing it at executor return', async () => {
  const owner = {},
    before = desktopStreamBudget.snapshot().usedBytes;
  const result = await run({ retentionOwner: owner });
  expect(result.status).toBe('completed');
  expect(desktopStreamBudget.snapshot().usedBytes).toBeGreaterThan(before);
  releaseClosedRunState(owner);
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(before);
});

it('rejects oversized input-request schema before suspension or any effect', async () => {
  let effects = 0;
  const result = await run({
    resolveArguments: async () => ({ arguments: {}, missingInput: { requestId: 'too-large', schema: { description: 'x'.repeat(1024 * 1024) } } }),
    executeEffect: async () => {
      effects++;
      return { ok: true, value: 'unused' };
    },
  });
  expect(result.status).toBe('failed');
  expect(result.stopReason).toBe('CLOSED_EXECUTION_CAPACITY_EXCEEDED');
  expect(result.inputRequest).toBeUndefined();
  expect(effects).toBe(0);
});

it('does not dispatch another decision once the resumed trace has no entry capacity', async () => {
  let decisions = 0;
  const result = await run({
    initialState: { steps: 0, effects: 0, observations: [], completedEffectFingerprints: [], trace: Array.from({ length: 4096 }, () => ({})) },
    decide: async () => {
      decisions++;
      return { action: 'done' };
    },
  });
  expect(result.stopReason).toBe('CLOSED_EXECUTION_CAPACITY_EXCEEDED');
  expect(decisions).toBe(0);
});
