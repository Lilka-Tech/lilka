import { t as uiText } from '@/client/lilka/i18n';
import type { ActionSurfaceConfig } from '@/server/shared/types/action-surface';

interface AgentSource {
  id: string;
  name: string;
  description?: string;
  systemPrompt?: string;
  generationModelId?: string | null;
  toolUseMode?: string;
  skillUseMode?: string;
  mcpUseMode?: string;
  actionSurface?: ActionSurfaceConfig | null;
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
  generationModelId?: string | null;
  toolUseMode?: string;
  skillUseMode?: string;
  mcpUseMode?: string;
  actionSurface?: ActionSurfaceConfig | null;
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
    generationModelId: agent.generationModelId ?? null,
    toolUseMode: agent.toolUseMode,
    skillUseMode: agent.skillUseMode,
    mcpUseMode: agent.mcpUseMode,
    actionSurface: agent.actionSurface ? structuredClone(agent.actionSurface) : agent.actionSurface,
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
