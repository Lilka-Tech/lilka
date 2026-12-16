import { describe, expect, it } from 'bun:test';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { buildMemoryTaskAction, DotAgentsMemoryTaskExecutorService } from '@/server/lilka/messages/outbound/adapters/dotagents-memory-task-executor.service';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';

describe('buildMemoryTaskAction', () => {
  it('builds an agent action carrying the prompt, tier and output paths', () => {
    const action = buildMemoryTaskAction({
      task: {
        id: 'extractor',
        action: 'run_agent_task',
        modelTier: 'system1',
        prompt: 'Extract durable facts from this turn.',
        outputs: { project_scope: '.agents/memories/facts/2026-12-08-caleul.md' },
      },
      agentId: 'agent-1',
      engineSource: 'conversation',
      tierReference: 'ollama/qwen3',
    });

    expect(action).not.toBeNull();
    expect(action?.config.kind).toBe('agent');
    expect(action?.config.agent).toEqual({ type: 'agent', id: 'agent-1' });
    expect(action?.config.engineSource).toBe('conversation');
    expect(action?.config.inputTemplate).toContain('Extract durable facts from this turn.');
    expect(action?.config.inputTemplate).toContain('Model tier: ollama/qwen3');
    expect(action?.config.inputTemplate).toContain('project_scope: .agents/memories/facts/2026-12-08-caleul.md');
    expect(action?.id).toBe('dotagents:extractor');
  });

  it('returns null when the prompt file was not resolved', () => {
    expect(buildMemoryTaskAction({ task: { id: 'missing', action: 'run_agent_task' }, agentId: 'agent-1', engineSource: 'conversation' })).toBeNull();
  });
});

function executorFixture(options: { tierModel?: string } = {}) {
  const actions: { engineSource?: string; agentId?: unknown }[] = [];
  const globalAgent = { id: 'global-agent', name: 'lilkagent', scopeProjectId: null, executionSequence: [] };
  const reasoningAgent = {
    id: 'reasoning-agent',
    name: 'Reasoning runner',
    scopeProjectId: null,
    executionSequence: [{ type: 'model', id: 'model-o3' }],
  };
  const repositories = new Map<unknown, unknown>([
    [AgentEntity, { findOne: async () => globalAgent, find: async () => [globalAgent, reasoningAgent] }],
    [ProviderEntity, { findOne: async () => ({ id: 'provider-1', name: 'openai' }) }],
    [
      ModelEntity,
      {
        findOne: async () => (options.tierModel ? { id: 'model-unowned', name: options.tierModel } : { id: 'model-o3', name: 'o3' }),
      },
    ],
  ]);
  const executor = new DotAgentsMemoryTaskExecutorService(
    { getRepository: (entity: unknown) => repositories.get(entity) } as never,
    {
      resolve: async (tier: string) => ({ tier, effectiveTier: tier, reference: 'openai/o3', providerId: 'openai', modelName: 'o3' }),
    } as never,
    {
      execute: async (action: { config: { engineSource?: string; agent?: unknown } }) => {
        actions.push({ engineSource: action.config.engineSource, agentId: action.config.agent });
      },
    } as never,
  );
  return { executor, actions };
}

describe('DotAgentsMemoryTaskExecutorService engine selection', () => {
  it('uses the agent that owns the resolved tier model', async () => {
    const { executor, actions } = executorFixture();
    await executor.execute(
      [{ id: 'consolidator', action: 'run_agent_task', modelTier: 'reasoning', prompt: 'Consolidate.' }],
      { projectId: 'project-1' },
      { user: 'user-1', project: 'project-1', agent: 'agent-1' },
      {},
    );
    expect(actions[0]?.engineSource).toBe('agent');
    expect(actions[0]?.agentId).toEqual({ type: 'agent', id: 'reasoning-agent' });
  });

  it('falls back to the conversation engine when no agent owns the tier model', async () => {
    const { executor, actions } = executorFixture({ tierModel: 'unowned-model' });
    await executor.execute(
      [{ id: 'extractor', action: 'run_agent_task', modelTier: 'system1', prompt: 'Extract.' }],
      { projectId: 'project-1' },
      { user: 'user-1', project: 'project-1', agent: 'agent-1' },
      {},
    );
    expect(actions[0]?.engineSource).toBe('conversation');
    expect(actions[0]?.agentId).toEqual({ type: 'agent', id: 'global-agent' });
  });
});
