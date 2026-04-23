import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { StepLookupContract } from '../../domain/contracts/step-lookup.contract';
import type { AgencyStepView } from '../../domain/dtos/agency.dto';

@Injectable()
export class StepLookupAdapter implements StepLookupContract {
  constructor(
    @InjectRepository(StepEntity)
    private readonly stepRepo: Repository<StepEntity>,
  ) {}

  async findByAgencyId(agencyId: string, options?: { deep?: boolean }): Promise<AgencyStepView[]> {
    const steps = await this.stepRepo.find({
      where: { agencyId },
      relations: options?.deep ? ['agent', 'subAgency'] : [],
      order: { order: 'ASC' },
    });
    return steps.map((step) => this.toView(step));
  }

  async findByAgencyIds(agencyIds: string[]): Promise<Map<string, AgencyStepView[]>> {
    const bucket = new Map<string, AgencyStepView[]>();
    if (agencyIds.length === 0) return bucket;
    const steps = await this.stepRepo.find({
      where: { agencyId: In(agencyIds) },
      order: { order: 'ASC' },
    });
    for (const step of steps) {
      const list = bucket.get(step.agencyId) ?? [];
      list.push(this.toView(step));
      bucket.set(step.agencyId, list);
    }
    return bucket;
  }

  private toView(step: StepEntity): AgencyStepView {
    return {
      id: step.id,
      agencyId: step.agencyId,
      name: step.name,
      description: step.description,
      order: step.order,
      agent: step.agent ? { id: step.agent.id, name: step.agent.name } : null,
      subAgency: step.subAgency ? { id: step.subAgency.id, name: step.subAgency.name } : null,
    };
  }
}
