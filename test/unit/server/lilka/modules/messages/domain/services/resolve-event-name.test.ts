import { describe, expect, it } from 'bun:test';
import { resolveEventName, type StableBoundary, type StablePhase } from '@/server/lilka/messages/domain/services/stable-agent-lifecycle';
import type { HookEventName } from '@/server/shared/hooks';

type Case = {
  boundary: StableBoundary;
  phase: StablePhase;
  ctx?: { operationKind?: string; parentRunId?: string };
  expected: HookEventName | null;
};

describe('resolveEventName', () => {
  const cases: Array<[string, Case]> = [
    // Root run → session_*
    ['run.before (root)', { boundary: 'run', phase: 'before', expected: 'session_start' }],
    ['run.after (root)', { boundary: 'run', phase: 'after', expected: 'session_end' }],
    // Subagent run (parentRunId) → subagent_*
    ['run.before (child)', { boundary: 'run', phase: 'before', ctx: { parentRunId: 'p1' }, expected: 'subagent_start' }],
    ['run.after (child)', { boundary: 'run', phase: 'after', ctx: { parentRunId: 'p1' }, expected: 'subagent_stop' }],
    ['run.cancel', { boundary: 'run', phase: 'cancel', expected: 'run_cancel' }],
    ['run.cancel (child stays run_cancel)', { boundary: 'run', phase: 'cancel', ctx: { parentRunId: 'p1' }, expected: 'run_cancel' }],
    // Turn → agent_message_* / turn_interrupt
    ['turn.before', { boundary: 'turn', phase: 'before', expected: 'agent_message_before' }],
    ['turn.after', { boundary: 'turn', phase: 'after', expected: 'agent_message_after' }],
    ['turn.cancel', { boundary: 'turn', phase: 'cancel', expected: 'turn_interrupt' }],
    // Context assembly → user_message_*
    ['context.before assembly', { boundary: 'context', phase: 'before', ctx: { operationKind: 'assembly' }, expected: 'user_message_before' }],
    ['context.after assembly', { boundary: 'context', phase: 'after', ctx: { operationKind: 'assembly' }, expected: 'user_message_after' }],
    // Context compression → context_compression_*
    ['context.before compression', { boundary: 'context', phase: 'before', ctx: { operationKind: 'compression' }, expected: 'context_compression_before' }],
    ['context.after compression', { boundary: 'context', phase: 'after', ctx: { operationKind: 'compression' }, expected: 'context_compression_after' }],
    ['context.before reset', { boundary: 'context', phase: 'before', ctx: { operationKind: 'reset' }, expected: 'session_reset' }],
    // Tool → tool_calling_*
    ['tool.before', { boundary: 'tool', phase: 'before', expected: 'tool_calling_before' }],
    ['tool.after', { boundary: 'tool', phase: 'after', expected: 'tool_calling_after' }],
    ['tool.error', { boundary: 'tool', phase: 'error', expected: 'tool_calling_error' }],
    ['tool.cancel → tool_calling_error', { boundary: 'tool', phase: 'cancel', expected: 'tool_calling_error' }],
  ];

  for (const [name, { boundary, phase, ctx, expected }] of cases) {
    it(`maps ${name} → ${expected}`, () => {
      expect(resolveEventName(boundary, phase, ctx ?? {})).toBe(expected);
    });
  }

  it('covers all 16 catalog events across the mapping', () => {
    const produced = new Set(cases.map(([, c]) => c.expected).filter((event): event is HookEventName => event !== null));
    const catalog: HookEventName[] = [
      'session_start',
      'session_end',
      'session_reset',
      'run_cancel',
      'subagent_start',
      'subagent_stop',
      'user_message_before',
      'user_message_after',
      'agent_message_before',
      'agent_message_after',
      'turn_interrupt',
      'context_compression_before',
      'context_compression_after',
      'tool_calling_before',
      'tool_calling_after',
      'tool_calling_error',
    ];
    for (const event of catalog) expect(produced.has(event)).toBe(true);
    expect(produced.size).toBe(16);
  });

  describe('returns null for unmapped combinations', () => {
    const nullCases: Array<[string, Case]> = [
      ['run.error (no mapped event)', { boundary: 'run', phase: 'error', expected: null }],
      ['turn.error (no mapped event)', { boundary: 'turn', phase: 'error', expected: null }],
      ['context.before without operationKind', { boundary: 'context', phase: 'before', expected: null }],
      ['context.after without operationKind', { boundary: 'context', phase: 'after', expected: null }],
      ['context.cancel assembly', { boundary: 'context', phase: 'cancel', ctx: { operationKind: 'assembly' }, expected: null }],
      ['context.error compression', { boundary: 'context', phase: 'error', ctx: { operationKind: 'compression' }, expected: null }],
      ['context unknown operationKind', { boundary: 'context', phase: 'before', ctx: { operationKind: 'scheduled-automation' }, expected: null }],
    ];
    for (const [name, { boundary, phase, ctx, expected }] of nullCases) {
      it(`${name} → null (silent skip)`, () => {
        expect(resolveEventName(boundary, phase, ctx ?? {})).toBe(expected);
      });
    }
  });
});
