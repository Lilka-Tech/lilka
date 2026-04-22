import { Injectable } from '@nestjs/common';
import { AgentPackageMapperContract } from '../../domain/contracts/agent-package-mapper.contract';
import type { AgentExportView } from '../../domain/types/export-views';
import type { PackageAgent } from '../../domain/types/package.types';

@Injectable()
export class AgentPackageMapper extends AgentPackageMapperContract {
  toPackageAgent(agent: AgentExportView): PackageAgent {
    return {
      name: agent.name,
      description: agent.description,
      systemPrompt: agent.systemPrompt,
      temperature: agent.temperature ?? null,
      maxTokens: agent.maxTokens ?? null,
      topP: agent.topP ?? null,
      presencePenalty: agent.presencePenalty ?? null,
      frequencyPenalty: agent.frequencyPenalty ?? null,
      modelRef: agent.model ? { providerName: agent.model.provider.name, modelName: agent.model.name } : null,
      toolRefs: (agent.toolPermissions ?? []).map((tp) => ({
        toolName: tp.tool.name,
      })),
      skillRefs: (agent.skills ?? []).map((s) => s.name),
    };
  }
}
