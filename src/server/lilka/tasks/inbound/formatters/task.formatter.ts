import { Injectable } from '@nestjs/common';
import type { TaskEntity } from '../../domain/entities/task.entity';

@Injectable()
export class TaskFormatter {
  toTaskResponse(entity: TaskEntity) {
    return {
      id: entity.id,
      type: entity.type,
      status: entity.status,
      input: entity.input ?? null,
      output: entity.output ?? null,
      agencyId: entity.agencyId ?? null,
      stepId: entity.stepId ?? null,
      commandId: entity.commandId ?? null,
      agentId: entity.agentId ?? null,
      targetStepId: entity.targetStepId ?? null,
      dependsOnTaskId: entity.dependsOnTaskId ?? null,
      completedStepIds: entity.completedStepIds ?? null,
      stepExecutions: entity.stepExecutions ?? null,
      agencyVersionId: entity.agencyVersionId ?? null,
      agencyVersionLabel: entity.agencyVersionLabel ?? null,
      agentVersions: entity.agentVersions ?? null,
      tokensIn: entity.tokensIn ?? null,
      tokensOut: entity.tokensOut ?? null,
      costUsd: entity.costUsd ?? null,
      durationMs: entity.durationMs ?? null,
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
    };
  }

  toTaskListResponse(entities: TaskEntity[]) {
    return entities.map((entity) => this.toTaskResponse(entity));
  }
}
