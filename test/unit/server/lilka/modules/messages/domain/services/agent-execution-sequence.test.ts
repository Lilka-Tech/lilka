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

  it('synthesizes ACP providers from legacy agent fields', () => {
    const entries = resolveAgentExecutionEntries(
      agent({
        acpProvider: { id: 'acp-1', name: 'Cursor', command: 'cursor-agent' },
        fallbackAcpProviders: [{ id: 'acp-2', name: 'Fallback', command: 'fallback-agent' }],
      }),
    );

    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ type: 'acp', id: 'acp-1' });
    expect(entries[1]).toMatchObject({ type: 'acp', id: 'acp-2' });
  });

  it('falls back to the configured model when no ACP backend exists', () => {
    const entries = resolveAgentExecutionEntries(agent({ model: { id: 'model-1', name: 'Local model' } as AgentEntity['model'] }));
    expect(entries).toEqual([{ type: 'model', id: 'model-1', entity: expect.objectContaining({ name: 'Local model' }) }]);
  });
});
