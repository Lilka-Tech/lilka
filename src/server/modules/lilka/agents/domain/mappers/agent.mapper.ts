import type { AgentEntity } from '../entities/agent.entity';

export function toAgentDto(entity: AgentEntity) {
  return {
    ...entity,
    inputModalities: entity.model?.inputModalities ?? null,
    outputModalities: entity.model?.outputModalities ?? null,
  };
}

export function toAgentDtoList(entities: AgentEntity[]) {
  return entities.map(toAgentDto);
}
