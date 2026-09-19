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
