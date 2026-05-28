import { Injectable } from '@nestjs/common';
import type { PackageAgent } from '@/server/lilka/packages/domain/types/package.types';
import type { AgentExportView } from '../../domain/contracts/package-resource.contract';

type LegacyAgentToolPermission = {
  tool?: { name: string } | null;
};

@Injectable()
export class AgentPackageMapper {
  toPackageAgent(agent: AgentExportView): PackageAgent {
    const toolPermissions = agent.toolCallPermissions ?? (agent as unknown as { toolPermissions?: LegacyAgentToolPermission[] }).toolPermissions ?? [];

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
      toolRefs: toolPermissions.flatMap((permission) => (permission.tool?.name ? [{ toolName: permission.tool.name }] : [])),
      skillRefs: (agent.skills ?? []).map((s) => s.name),
    };
  }
}
