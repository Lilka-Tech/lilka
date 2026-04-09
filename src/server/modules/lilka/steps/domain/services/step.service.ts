import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { DeleteResult } from 'typeorm';
import { StepEntity } from '../entities/step.entity';
import { StepRepository } from '../repositories/step.repository';

export interface StepCreateData {
  agencyId: string;
  agentId?: string;
  subAgencyId?: string;
  name: string;
  description?: string;
  order?: number;
  parentId?: string;
  numberOfReexecutions?: number;
  isQualityGate?: boolean;
  returnToStepId?: string;
  maxRetries?: number;
}

export interface StepUpdateData {
  id: string;
  name?: string;
  description?: string;
  order?: number;
  agentId?: string;
  subAgencyId?: string | null;
  numberOfReexecutions?: number;
  isQualityGate?: boolean;
  returnToStepId?: string | null;
  maxRetries?: number;
}

@Injectable()
export class StepService {
  constructor(
    private readonly stepRepository: StepRepository,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async querySteps(
    options: { limit?: number; offset?: number } = {},
  ): Promise<{ data: StepEntity[]; total: number }> {
    return this.stepRepository.findAll(options);
  }

  async queryStepById(id: string): Promise<StepEntity | null> {
    return this.stepRepository.findById(id);
  }

  async queryStepsByAgency(agencyId: string): Promise<StepEntity[]> {
    return this.stepRepository.findByAgency(agencyId);
  }

  async createStep(data: StepCreateData): Promise<StepEntity> {
    await this.validateQualityGate(data);
    const result = await this.stepRepository.create(data);
    this.eventEmitter.emit('step.created', result);
    return result;
  }

  async updateStep(data: StepUpdateData): Promise<StepEntity | null> {
    await this.validateQualityGate(data);
    if (data.order !== undefined) {
      await this.validateReorderDoesNotBreakQualityGates(data.id, data.order);
    }
    const result = await this.stepRepository.update(data);
    if (result) this.eventEmitter.emit('step.updated', result);
    return result;
  }

  async deleteStep(id: string): Promise<DeleteResult> {
    try {
      const result = await this.stepRepository.delete(id);
      this.eventEmitter.emit('step.deleted', id);
      return result;
    } catch (error: any) {
      if (error?.code === '23503' || error?.message?.includes('RESTRICT')) {
        const step = await this.stepRepository.findById(id);
        throw new Error(
          `Cannot delete step "${step?.name ?? id}": it is the return target of a quality gate. Remove the quality gate configuration first.`,
        );
      }
      throw error;
    }
  }

  private async validateQualityGate(data: StepCreateData | StepUpdateData): Promise<void> {
    const isQualityGate = 'isQualityGate' in data ? data.isQualityGate : false;
    if (!isQualityGate) return;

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

    // For updates without order, fetch the current step's order from DB
    let currentOrder = 'order' in data ? data.order : undefined;
    if (currentOrder === undefined && 'id' in data) {
      const existingStep = await this.stepRepository.findById((data as StepUpdateData).id);
      currentOrder = existingStep?.order;
    }

    if (currentOrder !== undefined && targetStep.order >= currentOrder) {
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
