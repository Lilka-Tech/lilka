import { describe, expect, test } from 'bun:test';
import { OperationalResultSchema } from '@/server/shared/types/operational-result';

const engine = { kind: 'decision' as const, provider: 'laya', model: 'laya-local' };

describe('OperationalResultSchema', () => {
  test('keeps persisted version 1 results readable', () => {
    const result = OperationalResultSchema.safeParse({
      version: 1,
      engine,
      durationMs: 12,
      outcomes: [{ kind: 'conclusion', id: 'done', status: 'completed', result: { ok: true } }],
    });

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.version).toBe(1);
  });

  test('represents typed decisions, proposals, calls, observations, input, collections and conclusions in version 2', () => {
    const result = OperationalResultSchema.safeParse({
      version: 2,
      engine,
      effectivePolicyHash: 'policy-hash',
      capabilitySetHash: 'capability-hash',
      traceRefs: ['trace:1', 'trace:2'],
      durationMs: 32,
      outcomes: [
        {
          kind: 'decision',
          id: 'decision-1',
          questionId: 'route',
          questionKind: 'choice',
          answer: { kind: 'choice', selectedId: 'tool:jira', probabilities: { 'tool:jira': 0.9, done: 0.1 } },
          disposition: 'qualified',
          threshold: 0.7,
          evidence: [],
        },
        {
          kind: 'action_proposal',
          id: 'proposal-1',
          decisionIds: ['decision-1'],
          capability: { kind: 'mcp', id: 'mcp:jira:search', transport: 'mcp' },
          operation: 'jira_search',
          arguments: { assignee: { value: 'me', source: 'authenticated_identity', sourceId: 'identity:user' } },
          effect: 'read',
          requiresConfirmation: false,
        },
        {
          kind: 'tool_call',
          id: 'call-1',
          proposalId: 'proposal-1',
          capabilityId: 'mcp:jira:search',
          arguments: { assignee: 'me' },
          effectFingerprint: 'effect-1',
        },
        {
          kind: 'observation',
          id: 'observation-1',
          proposalId: 'proposal-1',
          capability: { kind: 'mcp', id: 'mcp:jira:search', transport: 'mcp' },
          arguments: { assignee: { value: 'me', source: 'authenticated_identity', sourceId: 'identity:user' } },
          result: [{ key: 'LILKA-42' }],
          evidence: [{ sourceId: 'jira:LILKA-42' }],
        },
        {
          kind: 'input_request',
          id: 'input-1',
          requestId: 'request-1',
          checkpointVersion: 2,
          schema: { type: 'object', required: ['folder'], properties: { folder: { type: 'string' } } },
          fields: ['folder'],
        },
        {
          kind: 'collection',
          id: 'tickets',
          sourceObservationId: 'observation-1',
          presentation: { kind: 'table', columns: [{ key: 'key', label: 'Ticket' }] },
          rows: [{ key: 'LILKA-42' }],
        },
        {
          kind: 'conclusion',
          id: 'done',
          status: 'completed',
          stopReason: 'goal_completed',
          result: { ticketCount: 1 },
          recoverableAction: { kind: 'none' },
        },
      ],
    });

    expect(result.success).toBe(true);
    if (result.success && result.data.version === 2) {
      expect(result.data.outcomes.map((outcome) => outcome.kind)).toEqual([
        'decision',
        'action_proposal',
        'tool_call',
        'observation',
        'input_request',
        'collection',
        'conclusion',
      ]);
      expect(result.data.effectivePolicyHash).toBe('policy-hash');
      expect(result.data.capabilitySetHash).toBe('capability-hash');
    }
  });

  test('accepts safe raw collection fallback for unknown result shapes', () => {
    const parsed = OperationalResultSchema.safeParse({
      version: 2,
      engine,
      effectivePolicyHash: 'policy',
      capabilitySetHash: 'capabilities',
      traceRefs: [],
      durationMs: 1,
      outcomes: [
        {
          kind: 'collection',
          id: 'unknown',
          sourceObservationId: 'observation-1',
          presentation: { kind: 'raw' },
          raw: { vendorSpecific: { nested: true } },
        },
      ],
    });

    expect(parsed.success).toBe(true);
  });

  test('rejects out-of-range decisions and unbounded declared collections', () => {
    const invalidProbability = OperationalResultSchema.safeParse({
      version: 2,
      engine,
      effectivePolicyHash: 'policy',
      capabilitySetHash: 'capabilities',
      traceRefs: [],
      durationMs: 1,
      outcomes: [
        {
          kind: 'decision',
          id: 'decision-1',
          questionId: 'safe',
          questionKind: 'noul',
          answer: { kind: 'noul', probabilityTrue: 1.1 },
          disposition: 'qualified',
          threshold: 0.7,
          evidence: [],
        },
      ],
    });
    const tooManyRows = OperationalResultSchema.safeParse({
      version: 2,
      engine,
      effectivePolicyHash: 'policy',
      capabilitySetHash: 'capabilities',
      traceRefs: [],
      durationMs: 1,
      outcomes: [
        {
          kind: 'collection',
          id: 'too-large',
          sourceObservationId: 'observation-1',
          presentation: { kind: 'list', fields: ['value'] },
          rows: Array.from({ length: 201 }, (_, value) => ({ value })),
        },
      ],
    });

    expect(invalidProbability.success).toBe(false);
    expect(tooManyRows.success).toBe(false);
  });
});
