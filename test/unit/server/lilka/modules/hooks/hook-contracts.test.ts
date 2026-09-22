import { describe, expect, it } from 'bun:test';
import {
  ActionFailurePolicySchema,
  HookActionConfigSchema,
  HookActionGraphSchema,
  HookConditionSchema,
  HookEffectForEventSchema,
  HookEffectSchema,
  HookEventSchema,
  HookOwnerSchema,
  HookReferenceSchema,
} from '@/server/shared/hooks';

const id = (suffix: number) => `00000000-0000-4000-8000-${String(suffix).padStart(12, '0')}`;
const base = { id: id(1), enabled: true, order: 0, condition: null };
const command = (actionId = id(1)) => ({
  ...base,
  id: actionId,
  kind: 'command' as const,
  argv: ['echo', 'ok'],
  cwd: 'project' as const,
  timeoutMs: 1_000,
  outputLimit: 1_024,
});
const messages = (result: { success: boolean; error?: { issues: Array<{ message: string }> } }) => result.error?.issues.map((issue) => issue.message) ?? [];

describe('Hook contracts', () => {
  it('accepts every supported lifecycle boundary', () => {
    for (const boundary of ['run', 'turn', 'context', 'model', 'tool']) expect(HookEventSchema.safeParse({ boundary, phase: 'before' }).success).toBe(true);
  });
  it('rejects context cancellation with a stable diagnostic', () => {
    expect(messages(HookEventSchema.safeParse({ boundary: 'context', phase: 'cancel' }))).toContain('HOOK_EVENT_UNSUPPORTED_PHASE');
  });
  it('rejects historical System 1 and System 2 lifecycle names', () => {
    expect(HookEventSchema.safeParse({ boundary: 'system_1', phase: 'before' }).success).toBe(false);
    expect(HookActionConfigSchema.safeParse({ ...base, kind: 'system_2' }).success).toBe(false);
  });
  it('accepts typed owners', () => expect(HookOwnerSchema.parse({ type: 'project', id: id(9) })).toEqual({ type: 'project', id: id(9) }));
  it('rejects malformed owner ids', () => expect(HookOwnerSchema.safeParse({ type: 'agent', id: 'agent-name' }).success).toBe(false));
  it('accepts typed portable references', () => expect(HookReferenceSchema.parse({ type: 'tool', id: 'shell' })).toEqual({ type: 'tool', id: 'shell' }));
  it('rejects blank references', () => expect(HookReferenceSchema.safeParse({ type: 'tool', id: ' ' }).success).toBe(false));
  it('accepts bounded nested conditions', () =>
    expect(HookConditionSchema.safeParse({ op: 'all', conditions: [{ op: 'exists', path: 'tool.name' }] }).success).toBe(true));
  it('rejects unknown metadata paths', () => expect(HookConditionSchema.safeParse({ op: 'exists', path: 'process.env.SECRET' }).success).toBe(false));
  it('rejects unbounded condition children', () =>
    expect(HookConditionSchema.safeParse({ op: 'all', conditions: Array.from({ length: 17 }, () => ({ op: 'exists', path: 'tool.name' })) }).success).toBe(
      false,
    ));
  it('rejects condition depth above six', () => {
    let condition: unknown = { op: 'exists', path: 'tool.name' };
    for (let depth = 0; depth < 6; depth++) condition = { op: 'not', condition };
    expect(messages(HookConditionSchema.safeParse(condition))).toContain('HOOK_CONDITION_DEPTH_EXCEEDED');
  });
  it('accepts all seven Action kinds', () => {
    const actions = [
      { ...base, kind: 'agent', agent: { type: 'agent', id: 'writer' }, inputTemplate: 'write', timeoutMs: 100 },
      command(),
      { ...base, kind: 'script', script: { type: 'script', id: 'cleanup' }, args: [], timeoutMs: 100, outputLimit: 100 },
      { ...base, kind: 'tool', tool: { type: 'tool', id: 'shell' }, inputTemplate: '{}' },
      { ...base, kind: 'mcp', server: { type: 'mcp', id: 'github' }, toolName: 'search', inputTemplate: '{}' },
      { ...base, kind: 'retrieval', source: { type: 'retrieval', id: 'project-memory' }, queryTemplate: 'q', limit: 10 },
      { ...base, kind: 'transform', transform: { type: 'transform', id: 'rtk' }, config: {} },
    ];
    expect(actions.map((action) => HookActionConfigSchema.safeParse(action).success)).toEqual(Array(7).fill(true));
  });
  it('rejects a reference whose type does not match the Action', () =>
    expect(HookActionConfigSchema.safeParse({ ...base, kind: 'tool', tool: { type: 'agent', id: 'x' }, inputTemplate: '{}' }).success).toBe(false));
  it('bounds command timeout and output', () => {
    expect(HookActionConfigSchema.safeParse({ ...command(), timeoutMs: 0 }).success).toBe(false);
    expect(HookActionConfigSchema.safeParse({ ...command(), outputLimit: 10_000_001 }).success).toBe(false);
  });
  it('accepts the four explicit failure policies', () => {
    const policies = [{ kind: 'continue' }, { kind: 'stop' }, { kind: 'retry', maxAttempts: 3, delayMs: 10 }, { kind: 'fallback', actionId: id(2) }];
    expect(policies.map((policy) => ActionFailurePolicySchema.safeParse(policy).success)).toEqual([true, true, true, true]);
  });
  it('rejects unbounded retries', () => expect(ActionFailurePolicySchema.safeParse({ kind: 'retry', maxAttempts: 11, delayMs: 0 }).success).toBe(false));
  it('rejects a missing fallback target with a stable diagnostic', () => {
    const graph = [{ action: command(), failurePolicy: { kind: 'fallback', actionId: id(2) } }];
    expect(messages(HookActionGraphSchema.safeParse(graph))).toContain('HOOK_FALLBACK_NOT_FOUND');
  });
  it('rejects cyclic fallbacks with a stable diagnostic', () => {
    const graph = [
      { action: command(id(1)), failurePolicy: { kind: 'fallback', actionId: id(2) } },
      { action: command(id(2)), failurePolicy: { kind: 'fallback', actionId: id(1) } },
    ];
    expect(messages(HookActionGraphSchema.safeParse(graph))).toContain('HOOK_FALLBACK_CYCLE');
  });
  it('accepts every typed effect branch', () => {
    const effects = [
      { type: 'context.append', section: 'memory', contentRef: 'secure:1' },
      { type: 'context.replace', target: 'messages', contentRef: 'secure:2' },
      { type: 'tool.input.patch', patch: [{ op: 'replace', path: '/query', value: 'safe' }] },
      { type: 'tool.output.patch', patch: [{ op: 'remove', path: '/raw' }] },
      { type: 'run.metadata.patch', patch: [{ op: 'add', path: '/label', value: 'cron' }] },
      { type: 'reaction.dispatch', dispatchId: id(3) },
    ];
    expect(effects.map((effect) => HookEffectSchema.safeParse(effect).success)).toEqual(Array(6).fill(true));
  });
  it('accepts an effect permitted at its boundary', () =>
    expect(
      HookEffectForEventSchema.safeParse({
        event: { boundary: 'tool', phase: 'after' },
        effect: { type: 'tool.output.patch', patch: [{ op: 'remove', path: '/raw' }] },
      }).success,
    ).toBe(true));
  it('rejects an unsupported effect with a stable diagnostic', () => {
    const result = HookEffectForEventSchema.safeParse({
      event: { boundary: 'tool', phase: 'before' },
      effect: { type: 'context.append', section: 'memory', contentRef: 'secure:1' },
    });
    expect(messages(result)).toContain('HOOK_EFFECT_NOT_ALLOWED');
  });
});
