import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AgencyRepository } from '@/server/lilka/agencies/domain/repositories/agency.repository';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import type { UUID } from '@/server/shared/types/uuid';
import { type StepCreateData, StepRepository, type StepUpdateData } from '../repositories/step.repository';
import { AgencyStepOrderService } from '../services/agency-step-order.service';

@Injectable()
export class StepReferenceValidator {
  constructor(
    @InjectPinoLogger(StepReferenceValidator.name)
    private readonly logger: PinoLogger,
    private readonly stepRepository: StepRepository,
    private readonly agencyRepository: AgencyRepository,
    private readonly agentRepository: AgentRepository,
    private readonly stepOrderService: AgencyStepOrderService,
  ) {}

  async validateCreate(data: StepCreateData): Promise<StepCreateData> {
    await this.assertAgencyExists(data.agencyId, 'agencyId');
    await this.assertAgentExists(data.agentId);
    await this.assertAgencyExists(data.subAgencyId, 'subAgencyId');
    await this.assertStepReference(data.parentId, data.agencyId, 'parentId');

    if (data.allowedNextStepIds) {
      for (const nextStepId of data.allowedNextStepIds) {
        await this.assertStepReference(nextStepId, data.agencyId, 'allowedNextStepIds');
      }
    }
    if (data.stepKind === 'final' || data.stepKind === 'fail') {
      throw new BadRequestException('Terminal steps are managed by the agency terminal-step service');
    }
    const siblings = await this.stepRepository.findByAgency(data.agencyId);
    const order = data.order ?? this.stepOrderService.nextExecutableOrder(siblings, data.parentId ?? null);
    this.stepOrderService.assertExecutableOrderAvailable(siblings, data.parentId ?? null, order);
    return { ...data, order };
  }

  async validateUpdate(data: StepUpdateData): Promise<StepUpdateData> {
    const existing = await this.stepRepository.findById(data.id);
    if (!existing) {
      throw new NotFoundException(`Step with id ${data.id} not found`);
    }
    if (existing.stepKind === 'final' || existing.stepKind === 'fail' || data.stepKind === 'final' || data.stepKind === 'fail') {
      throw new BadRequestException('Terminal steps cannot be modified through the generic step API');
    }

    await this.assertAgentExists(data.agentId === null ? undefined : data.agentId);
    await this.assertAgencyExists(data.subAgencyId === null ? undefined : data.subAgencyId, 'subAgencyId');

    const parentId = data.parentId === null ? undefined : data.parentId;
    await this.assertStepReference(parentId, existing.agencyId, 'parentId');

    if (data.allowedNextStepIds) {
      for (const nextStepId of data.allowedNextStepIds) {
        await this.assertStepReference(nextStepId, existing.agencyId, 'allowedNextStepIds');
      }
    }
    if (data.parallelAgentIds) {
      for (const agentId of data.parallelAgentIds) await this.assertAgentExists(agentId);
    }
    if (data.parallelTasks) {
      for (const task of data.parallelTasks) await this.assertAgentExists(task.agentId);
    }

    if (data.order !== undefined || data.parentId !== undefined) {
      const targetParentId = data.parentId !== undefined ? data.parentId : (existing.parentId ?? null);
      const siblings = await this.stepRepository.findByAgency(existing.agencyId);
      this.stepOrderService.assertExecutableOrderAvailable(siblings, targetParentId, data.order ?? existing.order, data.id);
    }

    return data;
  }

  private async assertAgencyExists(id: string | undefined | null, field: 'agencyId' | 'subAgencyId'): Promise<void> {
    if (!id) return;
    this.logger.info(`validating ${field}=${id}`);
    await this.agencyRepository.findById(id as UUID);
  }

  private async assertAgentExists(id: string | undefined | null): Promise<void> {
    if (!id) return;
    this.logger.info(`validating agentId=${id}`);
    await this.agentRepository.findAgentById(id as UUID);
  }

  private async assertStepReference(id: string | undefined | null, agencyId: string, field: 'parentId' | 'allowedNextStepIds'): Promise<void> {
    if (!id) return;
    this.logger.info(`validating ${field}=${id}`);
    const step = await this.stepRepository.findById(id);
    if (!step) {
      throw new NotFoundException(`${field} "${id}" not found`);
    }
    if (step.agencyId !== agencyId) {
      throw new BadRequestException(`${field} "${id}" belongs to another agency`);
    }
  }
}
