import { Injectable } from '@nestjs/common';
import type { AgencyResponse } from '../../inbound/response-dtos/agency.response-dto';
import type { AgencyEntity } from '../../domain/entities/agency.entity';

@Injectable()
export class AgencyFormatter {
  toAgencyResponse(entity: AgencyEntity): AgencyResponse {
    return {
      id: entity.id,
      name: entity.name,
      description: entity.description,
      outputPath: entity.outputPath ?? null,
      outputFormat: entity.outputFormat,
      parentAgencyId: entity.parentAgencyId ?? null,
      triggerFolder: entity.triggerFolder ?? null,
      enableDirectChat: entity.enableDirectChat,
      steps: entity.steps?.map((step) => ({
        id: step.id,
        name: step.name,
        description: step.description ?? null,
        order: step.order,
        agent: step.agent ? { id: step.agent.id, name: step.agent.name } : null,
      })),
      parentAgency: entity.parentAgency
        ? { id: entity.parentAgency.id, name: entity.parentAgency.name }
        : null,
      childAgencies: entity.childAgencies?.map((child) => ({ id: child.id, name: child.name })),
    };
  }

  toAgencyListResponse(entities: AgencyEntity[]): AgencyResponse[] {
    return entities.map((entity) => this.toAgencyResponse(entity));
  }
}
