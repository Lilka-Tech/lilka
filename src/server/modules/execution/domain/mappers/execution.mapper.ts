import type { ExecutionEntity } from '../entities/execution.entity';

export function toExecutionDto(entity: ExecutionEntity) {
  return {
    id: entity.id,
    type: entity.type,
    agencyId: entity.agencyId ?? entity.agency?.id ?? null,
    stepId: entity.stepId ?? entity.step?.id ?? null,
    commandId: entity.commandId ?? entity.command?.id ?? null,
    taskId: entity.taskId ?? entity.task?.id ?? null,
    input: entity.input ?? null,
    output: entity.output ?? null,
    createdAt: entity.createdAt,
  };
}
