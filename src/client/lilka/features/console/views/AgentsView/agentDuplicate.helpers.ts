import { t as uiText } from '@/client/lilka/i18n';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';

interface AgentSource {
  id: string;
  name: string;
  description?: string;
  systemPrompt?: string;
  toolUseMode?: string;
  skillUseMode?: string;
  mcpUseMode?: string;
  reasoningEffort?: number;
  capabilityBindings?: Array<{
    id: string;
    agentId: string;
    sourceKind: string;
    localSkillId?: string;
    localMcpId?: string;
  }>;
  toolCallPermissions?: Array<{ kind: string; toolId: string }>;
  model?: { id: string } | null;
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  presencePenalty?: number;
  frequencyPenalty?: number;
}

interface AgentDuplicateInput {
  name: string;
  description?: string;
  systemPrompt?: string;
  toolUseMode?: string;
  skillUseMode?: string;
  mcpUseMode?: string;
  reasoningEffort?: number;
  capabilityBindings?: Array<{
    sourceKind: string;
    localSkillId?: string;
    localMcpId?: string;
  }>;
  toolCallPermissions?: Array<{ kind: string; toolId: string }>;
  modelId?: string;
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  presencePenalty?: number;
  frequencyPenalty?: number;
}

export function buildAgentDuplicateInput(agent: AgentSource): AgentDuplicateInput {
  return {
    name: uiText('console.copy.4b4cec', { value0: agent.name }),
    description: agent.description,
    systemPrompt: agent.systemPrompt,
    toolUseMode: agent.toolUseMode === AgentCapabilityMode.TOOL_NAMES ? AgentCapabilityMode.TOOL_NAMES : AgentCapabilityMode.DISCOVERY,
    skillUseMode: AgentCapabilityMode.DISCOVERY,
    mcpUseMode: AgentCapabilityMode.DISCOVERY,
    reasoningEffort: agent.reasoningEffort,
    capabilityBindings: agent.capabilityBindings?.map(({ sourceKind, localSkillId, localMcpId }) => ({
      sourceKind,
      localSkillId,
      localMcpId,
    })),
    toolCallPermissions: agent.toolCallPermissions,
    modelId: agent.model?.id,
    temperature: agent.temperature,
    maxTokens: agent.maxTokens,
    topP: agent.topP,
    presencePenalty: agent.presencePenalty,
    frequencyPenalty: agent.frequencyPenalty,
  };
}
