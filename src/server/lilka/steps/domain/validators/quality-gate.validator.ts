import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { StepEntity } from '../entities/step.entity';
import {
  type StepCreateData,
  StepRepository,
  type StepUpdateData,
} from '../repositories/step.repository';

@Injectable()
export class QualityGateValidator {
  constructor(
    private readonly logger: PinoLogger,
    private readonly stepRepository: StepRepository,
  ) {
    this.logger.setContext(QualityGateValidator.name);
  }

  async validateQualityGate(data: StepCreateData | StepUpdateData): Promise<void> {
    const isQualityGate = 'isQualityGate' in data ? data.isQualityGate : false;
    if (!isQualityGate) return;

    const targetStep = await this.validateQualityGateRef(data);

    const currentOrder = await this.resolveCurrentOrder(data);
    if (currentOrder !== undefined) {
      this.assertTargetOrderBefore(targetStep.order, currentOrder);
    }
  }

  async validateReorderDoesNotBreakQualityGates(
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
}
