import { Injectable } from '@nestjs/common';
import { StepRepository } from '@/server/lilka/steps/domain/repositories/step.repository';
import { StepBoundaryService } from '@/server/lilka/steps/domain/services/step-boundary.service';
import { StepLookupContract } from '../../domain/contracts/step-lookup.contract';
import type { AgencyStepView } from '../../domain/dtos/agency.dto';

@Injectable()
export class StepLookupAdapter implements StepLookupContract {
  constructor(private readonly stepRepo: StepRepository) {}

  async findByAgencyId(agencyId: string, options?: { deep?: boolean }): Promise<AgencyStepView[]> {
    const steps = await this.stepRepo.findByAgencyIdOrdered(agencyId, options?.deep ?? false);
    return StepBoundaryService.filterBoundarySteps(steps).map((step) => ({
      id: step.id,
      agencyId: step.agencyId,
      name: step.name,
      description: step.description,
      order: step.order,
      agent: step.agent ? { id: step.agent.id, name: step.agent.name } : null,
      subAgency: step.subAgency ? { id: step.subAgency.id, name: step.subAgency.name } : null,
      isQualityGate: step.isQualityGate,
      returnToStepId: step.returnToStepId ?? null,
      maxRetries: step.maxRetries,
    }));
  }

  async findByAgencyIds(agencyIds: string[]): Promise<Map<string, AgencyStepView[]>> {
    const bucket = new Map<string, AgencyStepView[]>();
    const steps = await this.stepRepo.findByAgencyIdsOrdered(agencyIds);
    for (const step of StepBoundaryService.filterBoundarySteps(steps)) {
      const list = bucket.get(step.agencyId) ?? [];
      list.push({
        id: step.id,
        agencyId: step.agencyId,
        name: step.name,
        description: step.description,
        order: step.order,
        agent: step.agent ? { id: step.agent.id, name: step.agent.name } : null,
        subAgency: step.subAgency ? { id: step.subAgency.id, name: step.subAgency.name } : null,
        isQualityGate: step.isQualityGate,
        returnToStepId: step.returnToStepId ?? null,
        maxRetries: step.maxRetries,
      });
      bucket.set(step.agencyId, list);
    }
    return bucket;
  }
}
