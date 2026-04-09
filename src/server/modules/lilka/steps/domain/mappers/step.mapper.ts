import type { StepEntity } from '../entities/step.entity';

export function toStepDto(entity: StepEntity): Record<string, unknown> {
  return {
    id: entity.id,
    name: entity.name,
    description: entity.description ?? null,
    order: entity.order,
    numberOfReexecutions: entity.numberOfReexecutions ?? null,
    agencyId: entity.agency?.id,
    agentId: entity.agent?.id ?? null,
    subAgencyId: entity.subAgency?.id ?? null,
    parentId: entity.parent?.id ?? null,
    isQualityGate: entity.isQualityGate ?? false,
    returnToStepId: entity.returnToStepId ?? null,
    maxRetries: entity.maxRetries ?? 3,
    parallelChildren: entity.parallelChildren?.map(toStepDto),
  };
}

export function toStepDtoList(entities: StepEntity[]) {
  return entities.map(toStepDto);
}
