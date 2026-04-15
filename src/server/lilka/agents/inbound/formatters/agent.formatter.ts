import { Injectable } from '@nestjs/common';
import type { AgentEntity } from '../../domain/entities/agent.entity';

@Injectable()
export class AgentFormatter {
  toAgentResponse(entity: AgentEntity) {
    return {
      ...entity,
      inputModalities: entity.model?.inputModalities ?? null,
      outputModalities: entity.model?.outputModalities ?? null,
    };
  }

  toAgentListResponse(entities: AgentEntity[]) {
    return entities.map((entity) => this.toAgentResponse(entity));
  }
}
