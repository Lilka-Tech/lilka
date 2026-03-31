import type { TaskEntity } from '../entities/task.entity';

export function toTaskDto(entity: TaskEntity) {
  return {
    id: entity.id,
    type: entity.type,
    status: entity.status,
    input: entity.input ?? null,
    output: entity.output ?? null,
    agencyId: entity.agencyId ?? null,
    stepId: entity.stepId ?? null,
    commandId: entity.commandId ?? null,
    targetStepId: entity.targetStepId ?? null,
    dependsOnTaskId: entity.dependsOnTaskId ?? null,
    completedStepIds: entity.completedStepIds ?? [],
    totalTokens: Number(entity.totalTokens || 0),
    promptTokens: Number(entity.promptTokens || 0),
    completionTokens: Number(entity.completionTokens || 0),
    totalCost: Number(entity.totalCost || 0),
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  };
}

export function toTaskDtoList(entities: TaskEntity[]) {
  return entities.map(toTaskDto);
}
