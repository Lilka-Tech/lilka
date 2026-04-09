import type { CommandEntity } from '../entities/command.entity';

export function toCommandDto(entity: CommandEntity) {
  return {
    id: entity.id,
    name: entity.name,
    description: entity.description,
    inputTemplate: entity.inputTemplate ?? null,
    agentId: entity.agent?.id ?? null,
  };
}

export function toCommandDtoList(entities: CommandEntity[]) {
  return entities.map(toCommandDto);
}
