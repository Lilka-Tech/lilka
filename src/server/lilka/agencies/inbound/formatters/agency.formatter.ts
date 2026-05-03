import { Injectable } from '@nestjs/common';
import type { AgencyEntity } from '../../domain/entities/agency.entity';
import type { AgencyWithSteps } from '../../domain/repositories/agency.repository';
import type { AgencyResponse } from '../../inbound/response-dtos/agency.response-dto';

@Injectable()
export class AgencyFormatter {
  toAgencyResponse(entity: AgencyEntity | AgencyWithSteps): AgencyResponse {
    const steps = 'steps' in entity ? entity.steps : undefined;
    return {
      id: entity.id,
      name: entity.name,
      description: entity.description,
      emoji: entity.emoji ?? null,
      outputPath: entity.outputPath ?? null,
      outputFormat: entity.outputFormat,
      parentAgencyId: entity.parentAgencyId ?? null,
      triggerFolder: entity.triggerFolder ?? null,
      steps: steps?.map((step) => ({
        id: step.id,
        name: step.name,
        description: step.description ?? null,
        order: step.order,
        agent: step.agent ? { id: step.agent.id, name: step.agent.name } : null,
        subAgency: step.subAgency ? { id: step.subAgency.id, name: step.subAgency.name } : null,
        parentId: step.parentId ?? null,
        numberOfReexecutions: step.numberOfReexecutions ?? null,
        isQualityGate: step.isQualityGate ?? false,
        returnToStepId: step.returnToStepId ?? null,
        maxRetries: step.maxRetries ?? 3,
        parallelChildren: step.parallelChildren,
      })),
      parentAgency: entity.parentAgency ? { id: entity.parentAgency.id, name: entity.parentAgency.name } : null,
      childAgencies: entity.childAgencies?.map((child) => ({ id: child.id, name: child.name })),
    };
  }

  toAgencyListResponse(entities: Array<AgencyEntity | AgencyWithSteps>): AgencyResponse[] {
    return entities.map((entity) => this.toAgencyResponse(entity));
  }
}
