import type { AgentResponse, CreateAgentInput } from '@/server/lilka/agents/inbound/dtos/agent.dto';

type AgentToolPermission = { toolId: string };

export function buildAgentDuplicateInput(agent: AgentResponse): CreateAgentInput {
  return {
    name: `${agent.name} (cópia)`,
    icon: agent.icon ?? undefined,
    image: agent.image ?? undefined,
    description: agent.description,
    systemPrompt: agent.systemPrompt,
    modelId: agent.model?.id,
    fallbackModelIds: agent.fallbackModels?.map((model) => model.id) ?? agent.fallbackModelIds,
    contextStrategy: agent.contextStrategy,
    toolCallPermissions: (agent.toolCallPermissions ?? []).flatMap((permission) => {
      if (permission.toolId) return [{ kind: 'tool' as const, toolId: (permission as AgentToolPermission).toolId }];
      return [];
    }),
    temperature: agent.temperature ?? undefined,
    topP: agent.topP ?? undefined,
    presencePenalty: agent.presencePenalty ?? undefined,
    frequencyPenalty: agent.frequencyPenalty ?? undefined,
    reasoningEffort: agent.reasoningEffort ?? undefined,
    toolUseMode: agent.toolUseMode,
    skillUseMode: agent.skillUseMode,
    mcpUseMode: agent.mcpUseMode,
  };
}
