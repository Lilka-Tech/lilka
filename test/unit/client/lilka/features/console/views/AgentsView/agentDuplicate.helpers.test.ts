import { describe, expect, it } from 'bun:test';
import { buildAgentDuplicateInput } from '@/client/lilka/features/console/views/AgentsView/agentDuplicate.helpers';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';

describe('buildAgentDuplicateInput', () => {
  it('normalizes capability modes to progressive and copies reasoning effort from the source agent', () => {
    const input = buildAgentDuplicateInput({
      id: 'agent-1',
      name: 'Planner',
      description: 'Plans work',
      systemPrompt: 'You plan',
      toolUseMode: AgentCapabilityMode.DISCOVERY,
      skillUseMode: AgentCapabilityMode.DISCOVERY,
      mcpUseMode: AgentCapabilityMode.DISCOVERY,
      reasoningEffort: 0.4,
      capabilityBindings: [
        {
          id: 'binding-1',
          agentId: 'agent-1',
          sourceKind: 'local_skill',
          localSkillId: 'skill-1',
        },
        {
          id: 'binding-2',
          agentId: 'agent-1',
          sourceKind: 'local_mcp',
          localMcpId: 'mcp-1',
        },
      ],
      toolCallPermissions: [{ kind: 'tool', toolId: 'tool-1' }],
      model: { id: 'model-1' },
      temperature: 0.2,
      maxTokens: 2048,
      topP: 0.9,
      presencePenalty: 0.1,
      frequencyPenalty: 0.2,
    } as any);

    expect(input.name).toBe('Planner (copy)');
    expect(input.toolUseMode).toBe(AgentCapabilityMode.DISCOVERY);
    expect(input.skillUseMode).toBe(AgentCapabilityMode.DISCOVERY);
    expect(input.mcpUseMode).toBe(AgentCapabilityMode.DISCOVERY);
    expect(input.reasoningEffort).toBe(0.4);
    expect(input.toolCallPermissions).toEqual([{ kind: 'tool', toolId: 'tool-1' }]);
    expect(input.modelId).toBe('model-1');
  });
});
