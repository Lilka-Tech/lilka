import { Injectable } from '@nestjs/common';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { AgentSnapshot } from '../../domain/dtos/messages.dto';
import { ModelSnapshotMapper } from './model-snapshot.mapper';

/**
 * Runtime-hydrated shape returned by AgentRepository.findById — TypeORM
 * loads `toolPermissions` via the relation declared on the join entity
 * even though the AgentEntity class itself no longer types the field.
 */
type HydratedAgent = AgentEntity & {
  toolPermissions?: Array<{ tool?: { name?: string } | null }>;
  mcpPermissions?: Array<{ mcp?: { name?: string } | null }>;
  skills?: Array<{ id: string; name: string; description: string }>;
};

@Injectable()
export class AgentSnapshotMapper {
  constructor(private readonly modelSnapshotMapper: ModelSnapshotMapper) {}

  toSnapshot(entity: AgentEntity): AgentSnapshot {
    const hydrated = entity as HydratedAgent;
    return {
      id: entity.id,
      name: entity.name,
      systemPrompt: entity.systemPrompt,
      temperature: entity.temperature,
      maxTokens: entity.maxTokens,
      topP: entity.topP,
      presencePenalty: entity.presencePenalty,
      frequencyPenalty: entity.frequencyPenalty,
      toolPermissions: hydrated.toolPermissions?.map((permission) => ({
        tool: permission.tool?.name ? { name: permission.tool.name } : null,
      })),
      mcpPermissions: hydrated.mcpPermissions?.map((permission) => ({
        mcp: permission.mcp?.name ? { name: permission.mcp.name } : null,
      })),
      skills: hydrated.skills?.map((skill) => ({
        id: skill.id,
        name: skill.name,
        description: skill.description,
      })),
      model: entity.model ? this.modelSnapshotMapper.toSnapshot(entity.model) : undefined,
    };
  }
}
