import type { AgentEntity } from '@/server/modules/lilka/agents/domain/entities/agent.entity';
import type { PackageAgent } from '../types/package.types';

export function toPackageAgent(entity: AgentEntity): PackageAgent {
  return {
    name: entity.name,
    description: entity.description,
    systemPrompt: entity.systemPrompt,
    temperature: entity.temperature ?? null,
    maxTokens: entity.maxTokens ?? null,
    topP: entity.topP ?? null,
    presencePenalty: entity.presencePenalty ?? null,
    frequencyPenalty: entity.frequencyPenalty ?? null,
    modelRef: entity.model
      ? { providerName: entity.model.provider.name, modelName: entity.model.name }
      : null,
    toolRefs: (entity.toolPermissions ?? []).map((tp) => ({
      toolName: tp.tool.name,
      needsApproval: tp.needsApproval,
    })),
    skillRefs: (entity.skills ?? []).map((s) => s.name),
  };
}
