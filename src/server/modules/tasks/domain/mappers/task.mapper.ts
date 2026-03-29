import type { TaskEntity } from '../entities/task.entity';

export function toTaskDto(entity: TaskEntity) {
  return {
    id: entity.id,
    agencyId: entity.agencyId,
    input: entity.input,
    output: entity.output ?? null,
    status: entity.status,
    targetStepId: entity.targetStepId ?? null,
    dependsOnTaskId: entity.dependsOnTaskId ?? null,
    completedStepIds: entity.completedStepIds ?? [],
    createdAt: entity.createdAt,
  };
}

export function toTaskDtoList(entities: TaskEntity[]) {
  return entities.map(toTaskDto);
}
