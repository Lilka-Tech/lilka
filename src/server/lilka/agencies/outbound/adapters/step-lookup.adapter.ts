import { Injectable } from '@nestjs/common';
import { StepRepository } from '@/server/lilka/steps/domain/repositories/step.repository';
import { StepLookupContract } from '../../domain/contracts/step-lookup.contract';
import type { AgencyStepView } from '../../domain/dtos/agency.dto';

@Injectable()
export class StepLookupAdapter implements StepLookupContract {
  constructor(private readonly stepRepo: StepRepository) {}

  async findByAgencyId(agencyId: string, options?: { deep?: boolean }): Promise<AgencyStepView[]> {
    const steps = await this.stepRepo.findByAgencyIdOrdered(agencyId, options?.deep ?? false);
    return steps.map((step) => ({
      id: step.id,
      agencyId: step.agencyId,
      name: step.name,
      description: step.description,
      order: step.order,
      agent: step.agent ? { id: step.agent.id, name: step.agent.name } : null,
      subAgency: step.subAgency ? { id: step.subAgency.id, name: step.subAgency.name } : null,
    }));
  }

  async findByAgencyIds(agencyIds: string[]): Promise<Map<string, AgencyStepView[]>> {
    const bucket = new Map<string, AgencyStepView[]>();
    const steps = await this.stepRepo.findByAgencyIdsOrdered(agencyIds);
    for (const step of steps) {
      const list = bucket.get(step.agencyId) ?? [];
      list.push({
        id: step.id,
        agencyId: step.agencyId,
        name: step.name,
        description: step.description,
        order: step.order,
        agent: step.agent ? { id: step.agent.id, name: step.agent.name } : null,
        subAgency: step.subAgency ? { id: step.subAgency.id, name: step.subAgency.name } : null,
      });
      bucket.set(step.agencyId, list);
    }
    return bucket;
  }
}
