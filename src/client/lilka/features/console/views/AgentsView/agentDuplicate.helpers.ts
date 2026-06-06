// @ts-nocheck
import type { AgentResponse, CreateAgentInput } from '@/server/lilka/agents/inbound/dtos/agent.dto';

type AgentToolPermission = { toolId: string };
type AgentMcpPermission = { mcpId: string };

export function buildAgentDuplicateInput(agent: AgentResponse): CreateAgentInput {
  return {
    name: `${agent.name} (cópia)`,
    emoji: agent.emoji ?? undefined,
    description: agent.description,
    systemPrompt: agent.systemPrompt,
    modelId: agent.model?.id,
    skillIds: (agent.skills ?? []).map((skill) => skill.id),
    toolCallPermissions: (agent.toolCallPermissions ?? []).flatMap((permission) => {
      if (permission.toolId) return [{ kind: 'tool' as const, toolId: (permission as AgentToolPermission).toolId }];
      if (permission.mcpId) return [{ kind: 'mcp' as const, mcpId: (permission as AgentMcpPermission).mcpId }];
      return [];
    }),
    temperature: agent.temperature ?? undefined,
    maxTokens: agent.maxTokens ?? undefined,
    topP: agent.topP ?? undefined,
    presencePenalty: agent.presencePenalty ?? undefined,
    frequencyPenalty: agent.frequencyPenalty ?? undefined,
    reasoningEffort: agent.reasoningEffort ?? undefined,
    toolUseMode: agent.toolUseMode,
    skillUseMode: agent.skillUseMode,
    mcpUseMode: agent.mcpUseMode,
  };
}
