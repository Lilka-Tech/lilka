import { describe, expect, it } from 'bun:test';
import { type ConversationProcessingRun, ConversationProcessingRunSchema } from '@/server/shared/types/conversation-processing';

const run: ConversationProcessingRun = {
  id: 'run',
  agencyId: 'agency',
  conversationId: 'conversation',
  projectId: 'project',
  sourceHash: 'source',
  policyHash: 'policy',
  status: 'partial',
  startedAt: '2026-09-19T20:00:00.000Z',
  completedAt: '',
  metrics: { elapsedMs: 0, decisionCalls: 1, generativeCalls: 0, delegations: 0 },
  events: [
    {
      id: 'event',
      evidence: {
        messageId: 'message',
        role: 'user',
        text: 'A project decision',
        contextMessageIds: ['message'],
        context: [{ messageId: 'message', role: 'user', text: 'A project decision' }],
      },
      evaluations: [{ id: 'durable', outcome: 'yes', probability: 0.9 }],
      subjects: [],
      routes: [
        {
          id: 'memory',
          destination: 'memory',
          status: 'proposed',
          proposalId: 'proposal',
          handoff: { evidence: { messageId: 'message' }, approvalRequired: true },
        },
      ],
      decision: { engine: { kind: 'decision', id: 'engine' }, durationMs: 12 },
    },
  ],
};

describe('conversation processing run response schema', () => {
  it('preserves persisted incremental runs, evidence, decisions and handoff metadata', () => {
    expect(ConversationProcessingRunSchema.parse(run)).toEqual(run);
    const completed = { ...run, status: 'completed', completedAt: '2026-09-19T20:00:01.000Z' };
    expect(ConversationProcessingRunSchema.parse(completed)).toEqual(completed);
  });

  it('rejects malformed nested evidence and unsupported route outcomes', () => {
    const event = run.events[0]!;
    expect(
      ConversationProcessingRunSchema.safeParse({ ...run, events: [{ ...event, evidence: { ...event.evidence, contextMessageIds: [42] } }] }).success,
    ).toBe(false);
    expect(
      ConversationProcessingRunSchema.safeParse({
        ...run,
        events: [{ ...event, evidence: { ...event.evidence, context: [{ messageId: 'message', role: 'user' }] } }],
      }).success,
    ).toBe(false);
    expect(
      ConversationProcessingRunSchema.safeParse({ ...run, events: [{ ...event, routes: [{ ...event.routes[0], status: 'executing-arbitrary-action' }] }] })
        .success,
    ).toBe(false);
  });

  it('requires the run identity and numeric metrics at the API boundary', () => {
    expect(ConversationProcessingRunSchema.safeParse({ ...run, agencyId: undefined }).success).toBe(false);
    expect(ConversationProcessingRunSchema.safeParse({ ...run, metrics: { ...run.metrics, decisionCalls: '1' } }).success).toBe(false);
    expect(ConversationProcessingRunSchema.safeParse({ ...run, status: 'unknown' }).success).toBe(false);
  });
});
