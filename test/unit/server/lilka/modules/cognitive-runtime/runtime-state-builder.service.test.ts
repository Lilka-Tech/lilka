import { describe, expect, test } from 'bun:test';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { RuntimeStateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/runtime-state-builder.service';

const baseAgent = { id: 'agent-1', toolUseMode: 'direct' } as AgentEntity;

describe('RuntimeStateBuilderService', () => {
  const builder = new RuntimeStateBuilderService();

  test('same inputs produce the same stateVersion', () => {
    const input = {
      agent: baseAgent,
      goal: 'fix bug',
      availableTools: [{ name: 'grep', description: 'search' }],
      toolPermissionCount: 1,
    };
    const first = builder.build(input);
    const second = builder.build(input);
    expect(first.stateVersion).toBe(second.stateVersion);
    expect(first.stateVersion).toMatch(/^[a-f0-9]{16}$/);
  });

  test('changing observable inputs changes stateVersion', () => {
    const base = {
      agent: baseAgent,
      availableTools: [{ name: 'grep', description: 'search' }],
      toolPermissionCount: 1,
    };
    const before = builder.build(base);
    const after = builder.build({
      ...base,
      knowledgeCandidates: [{ chunkId: 'chunk-1' as never, score: 0.9 }],
    });
    expect(before.stateVersion).not.toBe(after.stateVersion);
  });

  test('populates extended snapshot fields from caller input', () => {
    const snapshot = builder.build({
      agent: baseAgent,
      goal: 'route agency step',
      availableTools: [],
      toolPermissionCount: 0,
      stepId: 'step-1',
      agencyId: 'agency-1',
      workflowTransitions: [{ kind: 'CONTINUE', targetStepId: 'step-2', label: 'Continue' }],
      availableAgents: [{ agentId: 'sub-1' as never, name: 'Reviewer' }],
    });

    expect(snapshot.goal).toBe('route agency step');
    expect(snapshot.stepId).toBe('step-1');
    expect(snapshot.agencyId).toBe('agency-1');
    expect(snapshot.workflowTransitions).toHaveLength(1);
    expect(snapshot.availableAgents).toHaveLength(1);
  });

  test('permission snapshot includes sandbox flags', () => {
    const snapshot = builder.build({
      agent: baseAgent,
      availableTools: [],
      toolPermissionCount: 2,
      sandboxFlags: ['read-only'],
    });
    expect(snapshot.permissions.sandboxFlags).toEqual(['read-only']);
  });
});

describe('RuntimeStateBuilderService structured observations', () => {
  const builder = new RuntimeStateBuilderService();
  const agent = { id: '00000000-0000-4000-8000-000000000001', toolUseMode: 'direct', skillUseMode: 'direct', mcpUseMode: 'direct' } as any;
  const observation = {
    id: 'o1',
    proposalId: 'p1',
    capability: { kind: 'mcp', id: 'jira.search' },
    arguments: { status: 'open' },
    ok: true,
    value: { tickets: ['A-1'] },
    evidence: ['jira:A-1'],
  };
  const build = (observations: any[]) => builder.build({ agent, availableTools: [], toolPermissionCount: 1, observations });

  test('projects successful and failed results with source, arguments and evidence', () => {
    const state = build([observation, { ...observation, id: 'o2', ok: false, value: undefined, error: 'offline' }]);
    expect(state.artifacts?.[0]).toMatchObject({
      kind: 'observation',
      source: { proposalId: 'p1', capabilityKind: 'mcp', capabilityId: 'jira.search' },
      arguments: { status: 'open' },
      ok: true,
      output: { tickets: ['A-1'] },
      evidence: ['jira:A-1'],
    });
    expect(state.artifacts?.[1]).toMatchObject({ kind: 'observation', id: 'o2', ok: false, error: 'offline' });
  });

  test('records deterministic item and byte reduction', () => {
    const observations = Array.from({ length: 10 }, (_, index) => ({ ...observation, id: `o${index}`, value: { text: 'x'.repeat(3000) } }));
    const state = build(observations);
    expect(state.artifactReduction).toEqual({ total: 10, included: 8, omitted: 2, maxItems: 8, maxBytesPerObservation: 2000 });
    expect((state.artifacts?.[0] as any).reduction).toMatchObject({ truncated: true, originalBytes: 3011 });
  });

  test('changes version for relevant observation content and stays stable for equivalent object key order', () => {
    const first = build([observation]);
    const changed = build([{ ...observation, value: { tickets: ['A-2'] } }]);
    const equivalent = build([{ ...observation, value: { tickets: ['A-1'] }, arguments: { status: 'open' } }]);
    expect(first.stateVersion).not.toBe(changed.stateVersion);
    expect(first.stateVersion).toBe(equivalent.stateVersion);
  });
});
