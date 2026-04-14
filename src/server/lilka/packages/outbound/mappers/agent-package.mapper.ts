import { Injectable } from '@nestjs/common';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AgentPackageMapperContract } from '../../domain/contracts/agent-package-mapper.contract';
import type { PackageAgent } from '../../domain/types/package.types';

@Injectable()
export class AgentPackageMapper extends AgentPackageMapperContract {
  toPackageAgent(entity: AgentEntity): PackageAgent {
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
}
