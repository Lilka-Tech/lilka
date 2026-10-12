import { describe, expect, it } from 'bun:test';
import { buildExecutionSequenceFromLegacy, planAgentRuntimeMigration } from '@/server/lilka/agents/outbound/seed/execution-sequence-migration.seed';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';

describe('buildExecutionSequenceFromLegacy', () => {
  it('agent with only model + fallbackModelIds → sequence is [model, ...fallbacks] all type model', () => {
    const agent = {
      model: { id: 'model-1' },
      fallbackModelIds: ['model-2', 'model-3'],
      acpProvider: null,
      fallbackAcpProviderIds: [],
    };

    const result = buildExecutionSequenceFromLegacy(agent);

    expect(result).toEqual([
      { type: 'model', id: 'model-1' },
      { type: 'model', id: 'model-2' },
      { type: 'model', id: 'model-3' },
    ]);
  });

  it('agent with only acpProvider + fallbackAcpProviderIds → sequence is [acp, ...fallbacks] all type acp', () => {
    const agent = {
      model: null,
      fallbackModelIds: [],
      acpProvider: { id: 'acp-1' },
      fallbackAcpProviderIds: ['acp-2', 'acp-3'],
      type: AgentType.ACP,
    };

    const result = buildExecutionSequenceFromLegacy(agent);

    expect(result).toEqual([
      { type: 'acp', id: 'acp-1' },
      { type: 'acp', id: 'acp-2' },
      { type: 'acp', id: 'acp-3' },
    ]);
  });

  it('agent with both model and acpProvider (ACP type) → ACP entries first, then model entries', () => {
    const agent = {
      model: { id: 'model-1' },
      fallbackModelIds: ['model-2'],
      acpProvider: { id: 'acp-1' },
      fallbackAcpProviderIds: ['acp-2'],
      type: AgentType.ACP,
    };

    const result = buildExecutionSequenceFromLegacy(agent);

    expect(result).toEqual([
      { type: 'acp', id: 'acp-1' },
      { type: 'acp', id: 'acp-2' },
      { type: 'model', id: 'model-1' },
      { type: 'model', id: 'model-2' },
    ]);
  });

  it('agent with no backends → empty sequence', () => {
    const agent = {
      model: null,
      fallbackModelIds: [],
      acpProvider: null,
      fallbackAcpProviderIds: [],
    };

    const result = buildExecutionSequenceFromLegacy(agent);

    expect(result).toEqual([]);
  });

  it('agent with type=acp and acpCommand but no acpProvider → empty sequence (no ID to reference)', () => {
    const agent = {
      model: null,
      fallbackModelIds: [],
      acpProvider: null,
      fallbackAcpProviderIds: [],
      acpCommand: 'codex-acp',
      type: AgentType.ACP,
    };

    const result = buildExecutionSequenceFromLegacy(agent);

    expect(result).toEqual([]);
  });

  it('deduplicates fallback IDs that match the primary', () => {
    const agent = {
      model: { id: 'model-1' },
      fallbackModelIds: ['model-1', 'model-2'],
      acpProvider: null,
      fallbackAcpProviderIds: [],
    };

    const result = buildExecutionSequenceFromLegacy(agent);

    expect(result).toEqual([
      { type: 'model', id: 'model-1' },
      { type: 'model', id: 'model-2' },
    ]);
  });
});

describe('planAgentRuntimeMigration', () => {
  const available = { modelIds: new Set(['model-1', 'model-2']), acpIds: new Set(['acp-1']) };
  const base = {
    executionSequence: [],
    model: { id: 'model-1' },
    fallbackModelIds: [],
    acpProvider: null,
    fallbackAcpProviderIds: [],
    toolUseMode: 'progressive',
    skillUseMode: 'progressive',
    mcpUseMode: 'progressive',
    toolExecutionMode: 'sync',
  } as any;

  it('maps a legacy model preset to the ordered Engine target and keeps Harness modes', () => {
    const plan = planAgentRuntimeMigration({ ...base, executionStrategy: 'system_2_only' }, available);
    expect(plan.after.executionSequence).toEqual([{ type: 'model', id: 'model-1' }]);
    expect(plan.after.harness).toEqual({ toolUseMode: 'progressive', skillUseMode: 'progressive', mcpUseMode: 'progressive', toolExecutionMode: 'sync' });
    expect(plan.changed).toBe(true);
  });

  it('maps an explicit cognitive Engine order without topology substitution', () => {
    const plan = planAgentRuntimeMigration(
      {
        ...base,
        model: null,
        cognitivePolicy: {
          routes: {
            loop: {
              engines: [
                { kind: 'acp', id: 'acp-1' },
                { kind: 'model', id: 'model-2' },
              ],
            },
          },
        },
      },
      available,
    );
    expect(plan.after.executionSequence).toEqual([
      { type: 'acp', id: 'acp-1' },
      { type: 'model', id: 'model-2' },
    ]);
  });

  it('preserves an already edited target byte-for-byte', () => {
    const target = [{ type: 'model', id: 'model-2' }];
    const plan = planAgentRuntimeMigration({ ...base, executionSequence: target, model: { id: 'model-1' } }, available);
    expect(plan.after.executionSequence).toBe(target);
    expect(plan.diagnostics).toContainEqual({ source: 'executionSequence', code: 'edited_target_preserved' });
    expect(plan.changed).toBe(false);
  });

  it('reports a missing Engine without silently substituting another', () => {
    const plan = planAgentRuntimeMigration({ ...base, model: { id: 'missing' } }, available);
    expect(plan.after.executionSequence).toEqual([]);
    expect(plan.diagnostics).toContainEqual({ source: 'executionSequence', code: 'engine_reference_unresolved', reference: 'model:missing' });
  });

  it('reports decision Engines for explicit Hook Action binding', () => {
    const plan = planAgentRuntimeMigration({ ...base, decisionModelId: 'decision-1' }, available);
    expect(plan.diagnostics).toContainEqual({ source: 'decisionModelId', code: 'decision_engine_requires_hook_action', reference: 'decision-1' });
  });

  it('preserves a disabled route instead of falling back to a legacy model', () => {
    const plan = planAgentRuntimeMigration({ ...base, cognitivePolicy: { routes: {} } }, available);
    expect(plan.after.executionSequence).toEqual([]);
    expect(plan.diagnostics).toContainEqual({ source: 'cognitivePolicy.routes.loop', code: 'route_disabled' });
  });

  it('projects custom runtime profile and overrides into stable Hook source diagnostics', () => {
    const plan = planAgentRuntimeMigration(
      { ...base, runtimeProfile: 'balanced', runtimeBehaviorOverrides: { memory: { enabled: false }, tools: { enabled: true } } },
      available,
    );
    expect(plan.after.hookSources).toEqual(['runtimeProfile:balanced', 'runtimeBehaviorOverrides:memory', 'runtimeBehaviorOverrides:tools']);
  });

  it('is byte-stable when planned twice from the migrated target', () => {
    const first = planAgentRuntimeMigration(base, available);
    const second = planAgentRuntimeMigration({ ...base, executionSequence: first.after.executionSequence }, available);
    expect(JSON.stringify(second.after.executionSequence)).toBe(JSON.stringify(first.after.executionSequence));
    expect(second.changed).toBe(false);
  });
});
