import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AgencyRepository } from '@/server/lilka/agencies/domain/repositories/agency.repository';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import type { UUID } from '@/server/shared/types/uuid';
import { type StepCreateData, StepRepository, type StepUpdateData } from '../repositories/step.repository';

@Injectable()
export class StepReferenceValidator {
  constructor(
    @InjectPinoLogger(StepReferenceValidator.name)
    private readonly logger: PinoLogger,
    private readonly stepRepository: StepRepository,
    private readonly agencyRepository: AgencyRepository,
    private readonly agentRepository: AgentRepository,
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
    const order = data.order ?? (await this.resolveNextOrder(data.agencyId, data.parentId ?? null));
    await this.assertOrderAvailable(data.agencyId, data.parentId ?? null, order);
    return { ...data, order };
  }

  async validateUpdate(data: StepUpdateData): Promise<StepUpdateData> {
    const existing = await this.stepRepository.findById(data.id);
    if (!existing) {
      throw new NotFoundException(`Step with id ${data.id} not found`);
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

    if (data.order !== undefined) {
      const targetParentId = data.parentId !== undefined ? data.parentId : (existing.parentId ?? null);
      await this.assertOrderAvailable(existing.agencyId, targetParentId, data.order, data.id);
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

  private async resolveNextOrder(agencyId: string, parentId: string | null): Promise<number> {
    const siblings = await this.findSiblings(agencyId, parentId);
    if (siblings.length === 0) return 0;
    return Math.max(...siblings.map((step) => step.order)) + 1;
  }

  private async assertOrderAvailable(agencyId: string, parentId: string | null, order: number, excludeStepId?: string): Promise<void> {
    if (!Number.isInteger(order) || order < 0) {
      throw new BadRequestException('Step order must be a non-negative integer');
    }

    const siblings = await this.findSiblings(agencyId, parentId);
    const conflict = siblings.find((step) => step.id !== excludeStepId && step.order === order);
    if (!conflict) return;

    const nextOrder = siblings.length === 0 ? 0 : Math.max(...siblings.map((step) => step.order)) + 1;
    throw new ConflictException(
      `Step order ${order} is already used by "${conflict.name}" in this ${parentId ? 'parallel branch' : 'agency sequence'}. Use order ${nextOrder} to append, or update existing steps before retrying.`,
    );
  }

  private async findSiblings(agencyId: string, parentId: string | null) {
    const steps = await this.stepRepository.findByAgency(agencyId);
    return steps.filter((step) => (step.parentId ?? null) === parentId);
  }
}
