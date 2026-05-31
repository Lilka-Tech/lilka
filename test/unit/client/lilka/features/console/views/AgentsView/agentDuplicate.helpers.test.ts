import { describe, expect, it } from 'bun:test';
import { buildAgentDuplicateInput } from '@/client/lilka/features/console/views/AgentsView/agentDuplicate.helpers';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';

describe('buildAgentDuplicateInput', () => {
  it('copies capability modes and reasoning effort from the source agent', () => {
    const input = buildAgentDuplicateInput({
      id: 'agent-1',
      name: 'Planner',
      description: 'Plans work',
      systemPrompt: 'You plan',
      toolUseMode: AgentCapabilityMode.DISCOVERY,
      skillUseMode: AgentCapabilityMode.DISCOVERY,
      mcpUseMode: AgentCapabilityMode.DIRECT,
      reasoningEffort: 0.4,
      skills: [{ id: 'skill-1' }],
      toolPermissions: [{ toolId: 'tool-1' }],
      mcpPermissions: [{ mcpId: 'mcp-1' }],
      model: { id: 'model-1' },
      temperature: 0.2,
      maxTokens: 2048,
      topP: 0.9,
      presencePenalty: 0.1,
      frequencyPenalty: 0.2,
    } as any);

    expect(input.name).toBe('Planner (cópia)');
    expect(input.toolUseMode).toBe(AgentCapabilityMode.DISCOVERY);
    expect(input.skillUseMode).toBe(AgentCapabilityMode.DISCOVERY);
    expect(input.mcpUseMode).toBe(AgentCapabilityMode.DIRECT);
    expect(input.reasoningEffort).toBe(0.4);
    expect(input.skillIds).toEqual(['skill-1']);
    expect(input.toolPermissions).toEqual([{ toolId: 'tool-1' }]);
    expect(input.mcpPermissions).toEqual([{ mcpId: 'mcp-1' }]);
    expect(input.modelId).toBe('model-1');
  });
});
