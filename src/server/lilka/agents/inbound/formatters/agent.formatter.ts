import type { UUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { AgentEntity } from '../../domain/entities/agent.entity';
import type { AgentWithPermissions } from '../../domain/repositories/agent-permission.repository';
import type { AgentListResponse, AgentResponse } from '../dtos/agent.dto';

@Injectable()
export class AgentFormatter {
  toAgentResponse(entity: AgentEntity | AgentWithPermissions): AgentResponse {
    const permissions = entity as Partial<AgentWithPermissions>;

    return {
      id: entity.id,
      name: entity.name,
      description: entity.description,
      emoji: entity.emoji ?? null,
      systemPrompt: entity.systemPrompt,
      temperature: entity.temperature ?? null,
      maxTokens: entity.maxTokens ?? null,
      topP: entity.topP ?? null,
      presencePenalty: entity.presencePenalty ?? null,
      frequencyPenalty: entity.frequencyPenalty ?? null,
      model: entity.model
        ? {
            id: entity.model.id as UUID,
            name: entity.model.name,
            supportsTools: entity.model.supportsTools,
            supportsStreaming: entity.model.supportsStreaming,
            contextWindow: entity.model.contextWindow ?? null,
            provider: entity.model.provider
              ? {
                  id: entity.model.provider.id as UUID,
                  name: String(entity.model.provider.name),
                }
              : null,
            inputModalities: entity.model.inputModalities ?? null,
            outputModalities: entity.model.outputModalities ?? null,
            pricePerMTokensIn: entity.model.pricePerMTokensIn ?? null,
            pricePerMTokensOut: entity.model.pricePerMTokensOut ?? null,
          }
        : null,
      skills: entity.skills?.map((skill) => ({
        id: skill.id as UUID,
        name: skill.name,
        description: skill.description,
      })),
      toolPermissions: permissions.toolPermissions?.map((permission) => ({
        agentId: permission.agentId,
        toolId: permission.toolId,
      })),
      mcpPermissions: permissions.mcpPermissions?.map((permission) => ({
        agentId: permission.agentId,
        mcpId: permission.mcpId,
      })),
      inputModalities: entity.model?.inputModalities ?? null,
      outputModalities: entity.model?.outputModalities ?? null,
    };
  }

  toAgentListResponse(entities: Array<AgentEntity | AgentWithPermissions>): AgentListResponse {
    return entities.map((entity) => this.toAgentResponse(entity));
  }
}
