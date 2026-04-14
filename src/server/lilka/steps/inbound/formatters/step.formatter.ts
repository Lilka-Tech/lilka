import { Injectable } from '@nestjs/common';
import type { StepEntity } from '../../domain/entities/step.entity';

export interface StepDtoShape {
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
  parallelChildren: StepDtoShape[] | undefined;
}

@Injectable()
export class StepFormatter {
  toDto(entity: StepEntity): StepDtoShape {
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
      parallelChildren: entity.parallelChildren?.map((child) => this.toDto(child)),
    };
  }

  toDtoList(entities: StepEntity[]) {
    return entities.map((entity) => this.toDto(entity));
  }

  toPagedOutput(result: { data: StepEntity[]; total: number }) {
    return {
      data: this.toDtoList(result.data),
      total: result.total,
    };
  }
}
