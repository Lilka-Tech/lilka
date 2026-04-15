import { Injectable } from '@nestjs/common';
import type { StepEntity } from '../../domain/entities/step.entity';

export interface StepResponseShape {
  id: string;
  name: string;
  description: string | null;
  order: number;
  numberOfReexecutions: number | null;
  agencyId: string;
  agentId: string | null;
  subAgencyId: string | null;
  parentId: string | null;
  isQualityGate: boolean;
  returnToStepId: string | null;
  maxRetries: number;
  parallelChildren: StepResponseShape[] | undefined;
}

@Injectable()
export class StepFormatter {
  toStepResponse(entity: StepEntity): StepResponseShape {
    return {
      id: entity.id,
      name: entity.name,
      description: entity.description ?? null,
      order: entity.order,
      numberOfReexecutions: entity.numberOfReexecutions ?? null,
      agencyId: entity.agencyId,
      agentId: entity.agentId ?? null,
      subAgencyId: entity.subAgencyId ?? null,
      parentId: entity.parentId ?? null,
      isQualityGate: entity.isQualityGate,
      returnToStepId: entity.returnToStepId ?? null,
      maxRetries: entity.maxRetries,
      parallelChildren: entity.parallelChildren?.map((child) => this.toStepResponse(child)),
    };
  }

  toStepListResponse(entities: StepEntity[]) {
    return entities.map((entity) => this.toStepResponse(entity));
  }

  toStepPagedListResponse(result: { data: StepEntity[]; total: number }) {
    return {
      data: this.toStepListResponse(result.data),
      total: result.total,
    };
  }
}
