import { Injectable } from '@nestjs/common';
import type { DeleteResult } from 'typeorm';
import { EventPublisherContract } from '../contracts/event-publisher.contract';
import { StepEntity } from '../entities/step.entity';
import { PinoLogger } from 'nestjs-pino';
import {
  type StepCreateData,
  StepRepository,
  type StepUpdateData,
} from '../repositories/step.repository';

export type { StepCreateData, StepUpdateData };

@Injectable()
export class StepService {
  constructor(
    private readonly logger: PinoLogger,
    private readonly stepRepository: StepRepository,
    private readonly eventPublisher: EventPublisherContract,
  ) {
    this.logger.setContext(StepService.name);}

  async querySteps(
    options: { limit?: number; offset?: number } = {},
  ): Promise<{ data: StepEntity[]; total: number }> {
    this.logger.info('Querying all steps');
    return this.stepRepository.findAll(options);
  }

  async queryStepById(id: string): Promise<StepEntity | null> {
    this.logger.info(`Querying step by id: ${id}`);
    return this.stepRepository.findById(id);
  }

  async queryStepsByAgency(agencyId: string): Promise<StepEntity[]> {
    this.logger.info(`Querying steps for agency: ${agencyId}`);
    return this.stepRepository.findByAgency(agencyId);
  }

  async createStep(data: StepCreateData): Promise<StepEntity> {
    await this.validateQualityGate(data);
    const result = await this.stepRepository.create(data);
    this.eventPublisher.publish('step.created', result);
    return result;
  }

  async updateStep(data: StepUpdateData): Promise<StepEntity | null> {
    await this.validateQualityGate(data);
    if (data.order !== undefined) {
      await this.validateReorderDoesNotBreakQualityGates(data.id, data.order);
    }
    const result = await this.stepRepository.update(data);
    if (result) this.eventPublisher.publish('step.updated', result);
    return result;
  }

  async deleteStep(id: string): Promise<DeleteResult> {
    try {
      const result = await this.stepRepository.delete(id);
      this.eventPublisher.publish('step.deleted', id);
      return result;
    } catch (error) {
      if (this.isRestrictForeignKeyError(error)) {
        const step = await this.stepRepository.findById(id);
        throw new Error(
          `Cannot delete step "${step?.name ?? id}": it is the return target of a quality gate. Remove the quality gate configuration first.`,
        );
      }
      throw error;
    }
  }

  private isRestrictForeignKeyError(error: unknown): boolean {
    if (typeof error !== 'object' || error === null) return false;
    const code = (error as { code?: unknown }).code;
    if (code === '23503') return true;
    const message = (error as { message?: unknown }).message;
    return typeof message === 'string' && message.includes('RESTRICT');
  }

  private async validateQualityGate(data: StepCreateData | StepUpdateData): Promise<void> {
    const isQualityGate = 'isQualityGate' in data ? data.isQualityGate : false;
    if (!isQualityGate) return;

    const targetStep = await this.validateQualityGateRef(data);

    const currentOrder = await this.resolveCurrentOrder(data);
    if (currentOrder !== undefined) {
      this.assertTargetOrderBefore(targetStep.order, currentOrder);
    }
  }

  private async validateQualityGateRef(data: StepCreateData | StepUpdateData): Promise<StepEntity> {
    if (!data.agentId) {
      throw new Error('Quality gate steps require an agentId');
    }

    const returnToStepId = 'returnToStepId' in data ? data.returnToStepId : undefined;
    if (!returnToStepId) {
      throw new Error('Quality gate steps require a returnToStepId');
    }

    const targetStep = await this.stepRepository.findById(returnToStepId);
    if (!targetStep) {
      throw new Error(`returnToStepId "${returnToStepId}" not found`);
    }

    if (targetStep.parentId) {
      throw new Error('returnToStepId cannot point to a parallel child step');
    }

    return targetStep;
  }

  private async resolveCurrentOrder(
    data: StepCreateData | StepUpdateData,
  ): Promise<number | undefined> {
    const explicitOrder = 'order' in data ? data.order : undefined;
    if (explicitOrder !== undefined) return explicitOrder;

    if ('id' in data) {
      const existingStep = await this.stepRepository.findById((data as StepUpdateData).id);
      return existingStep?.order;
    }
    return undefined;
  }

  private assertTargetOrderBefore(targetOrder: number, currentOrder: number): void {
    if (targetOrder >= currentOrder) {
      throw new Error('returnToStepId must point to a step with lower order than the quality gate');
    }
  }

  private async validateReorderDoesNotBreakQualityGates(
    stepId: string,
    newOrder: number,
  ): Promise<void> {
    const step = await this.stepRepository.findById(stepId);
    if (!step) return;

    const agencySteps = await this.stepRepository.findByAgency(step.agencyId);

    const dependentGates = agencySteps.filter(
      (s) => s.isQualityGate && s.returnToStepId === stepId,
    );
    for (const gate of dependentGates) {
      if (newOrder >= gate.order) {
        throw new Error(
          `Cannot reorder step "${step.name}" to position ${newOrder}: quality gate "${gate.name}" requires it to be before position ${gate.order}`,
        );
      }
    }

    if (step.isQualityGate && step.returnToStepId) {
      const target = agencySteps.find((s) => s.id === step.returnToStepId);
      if (target && target.order >= newOrder) {
        throw new Error(
          `Cannot reorder quality gate "${step.name}" to position ${newOrder}: return target "${target.name}" must have a lower order`,
        );
      }
    }
  }
}
