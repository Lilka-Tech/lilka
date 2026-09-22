import { describe, expect, it } from 'bun:test';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { resolveAgentExecutionEntries } from '@/server/lilka/messages/domain/services/agent-execution-sequence';

function agent(overrides: Partial<AgentEntity> = {}): AgentEntity {
  return {
    id: 'agent-1',
    name: 'Agent',
    ...overrides,
  } as AgentEntity;
}

describe('resolveAgentExecutionEntries', () => {
  it('returns the hydrated execution sequence when present', () => {
    const resolved = [{ type: 'model' as const, id: 'model-1', entity: { id: 'model-1', name: 'GPT' } }];
    expect(resolveAgentExecutionEntries(agent({ resolvedExecutionSequence: resolved }))).toEqual(resolved);
  });

  it('preserves mixed Engine order as the explicit fallback order', () => {
    const resolved = [
      { type: 'model' as const, id: 'local-fast', entity: { id: 'local-fast', name: 'Local fast' } },
      { type: 'acp' as const, id: 'acp-1', entity: { id: 'acp-1', name: 'Claude ACP' } },
      { type: 'model' as const, id: 'traditional', entity: { id: 'traditional', name: 'Traditional' } },
    ];
    expect(resolveAgentExecutionEntries(agent({ resolvedExecutionSequence: resolved }))).toEqual(resolved);
  });

  it('does not synthesize an execution plan from legacy topology fields', () => {
    const entries = resolveAgentExecutionEntries(
      agent({
        executionStrategy: 'system_1_only' as never,
        decisionModelId: 'decision-model' as never,
        model: { id: 'legacy-model', name: 'Legacy model' } as AgentEntity['model'],
        acpProvider: { id: 'legacy-acp', name: 'Legacy ACP' } as AgentEntity['acpProvider'],
      }),
    );
    expect(entries).toEqual([]);
  });
});
