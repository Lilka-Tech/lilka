import { describe, expect, test } from 'bun:test';
import { effectiveRouteSource, resolveEffectiveCognitivePolicy } from '@/server/shared/cognitive/effective-cognitive-policy';
import { filterToolNames, filterToolRecord, isToolNameAllowedByFilter } from '@/server/shared/helpers/cognitive-tool-filter.helper';
import { CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';

const id = (digit: string) => `${digit.repeat(8)}-${digit.repeat(4)}-4${digit.repeat(3)}-8${digit.repeat(3)}-${digit.repeat(12)}`;
const policy = (routes: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  CognitivePolicySchema.parse({ version: 1, controller: 'closed', routes, ...extra });
const route = (engineId: string, extra: Record<string, unknown> = {}) => ({ engines: [{ kind: 'decision', id: engineId }], ...extra });

describe('resolveEffectiveCognitivePolicy', () => {
  test('disjoint allowlists stay deny-all through repeated merges and all filtering entry points', () => {
    const resolved = resolveEffectiveCognitivePolicy({
      agent: policy({}, { toolFilter: { allowed: ['read'] } }),
      project: policy({}, { toolFilter: { allowed: ['write'] } }),
    });
    expect(resolved.toolFilter).toEqual({ denied: [], allowed: [], denyAll: true });
    expect(['read', 'write', 'delete_all'].map((name) => isToolNameAllowedByFilter(name, resolved.toolFilter))).toEqual([false, false, false]);
    expect(filterToolNames(['read', 'write', 'delete_all'], resolved.toolFilter)).toEqual([]);
    expect(filterToolRecord({ read: {}, write: {}, delete_all: {} }, resolved)).toEqual({});
    const next = resolveEffectiveCognitivePolicy({ agent: policy({}, { toolFilter: resolved.toolFilter }), project: policy({}) });
    expect(filterToolRecord({ read: {} }, next)).toEqual({});
    expect(filterToolRecord({ read: {} }, policy({}))).toEqual({ read: {} });
  });
  test('preserves explicit agent routes and fills only missing operations from project defaults', () => {
    const resolved = resolveEffectiveCognitivePolicy({
      agent: policy({ loop: route(id('1'), { timeoutMs: 20_000 }) }),
      project: policy({ loop: route(id('2'), { timeoutMs: 30_000 }), tool_selection: route(id('2')) }),
    });

    expect(resolved.routes.loop?.engines[0]?.id).toBe(id('1'));
    expect(resolved.routes.tool_selection?.engines[0]?.id).toBe(id('2'));
    expect(effectiveRouteSource(resolved, 'loop')).toBe('agent');
    expect(effectiveRouteSource(resolved, 'tool_selection')).toBe('project_default');
  });

  test('does not erase an explicit route when project behavior is disabled or empty', () => {
    const agent = policy({ loop: route(id('1')) });
    const disabled = resolveEffectiveCognitivePolicy({ agent, project: policy({}), projectEnabled: false });
    const empty = resolveEffectiveCognitivePolicy({ agent, project: policy({}) });

    expect(disabled.routes.loop?.engines[0]?.id).toBe(id('1'));
    expect(empty.routes.loop?.engines[0]?.id).toBe(id('1'));
  });

  test('accumulates denylists, intersects allowlists, and tightens route limits', () => {
    const resolved = resolveEffectiveCognitivePolicy({
      agent: policy(
        { loop: route(id('1'), { timeoutMs: 20_000, maxRetries: 3, minConfidence: 0.5, onUnsupported: 'skip' }) },
        { deniedEngines: [{ kind: 'decision', id: id('3') }], toolFilter: { denied: ['delete'], allowed: ['read', 'write'] } },
      ),
      project: policy(
        { loop: route(id('2'), { timeoutMs: 10_000, maxRetries: 1, minConfidence: 0.8, onUnsupported: 'error' }) },
        { deniedEngines: [{ kind: 'model', id: id('4') }], toolFilter: { denied: ['shell'], allowed: ['read'] } },
      ),
      agentConfirmationRequirements: ['write'],
      projectConfirmationRequirements: ['external', 'write'],
    });

    expect(resolved.deniedEngines).toHaveLength(2);
    expect(resolved.toolFilter).toEqual({ denied: ['delete', 'shell'], allowed: ['read'] });
    expect(resolved.routes.loop).toMatchObject({ timeoutMs: 10_000, maxRetries: 1, minConfidence: 0.8, onUnsupported: 'error' });
    expect(resolved.provenance['routes.loop.limits']).toEqual({ source: 'project_restriction' });
    expect(resolved.confirmationRequirements).toEqual(['write', 'external']);
  });

  test('hashes canonical policy content independently from input key order', () => {
    const first = resolveEffectiveCognitivePolicy({ agent: policy({ loop: route(id('1')) }) });
    const second = resolveEffectiveCognitivePolicy({ agent: policy({ loop: { maxRetries: 0, engines: [{ id: id('1'), kind: 'decision' }] } }) });

    expect(second.effectivePolicyHash).toBe(first.effectivePolicyHash);
    expect(first.effectivePolicyHash).toMatch(/^[a-f0-9]{64}$/);
  });
});
