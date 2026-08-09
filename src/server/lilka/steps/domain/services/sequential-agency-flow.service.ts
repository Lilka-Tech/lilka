import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { StepRepository } from '../repositories/step.repository';
import { AgencyFinalStepService } from './agency-final-step.service';

/** Keeps agency routes explicit and linear. Terminal steps are the only route-less steps. */
@Injectable()
export class SequentialAgencyFlowService {
  constructor(
    @InjectPinoLogger(SequentialAgencyFlowService.name)
    private readonly logger: PinoLogger,
    private readonly stepRepository: StepRepository,
    private readonly agencyFinalStepService: AgencyFinalStepService,
  ) {}

  async normalize(agencyId: string): Promise<void> {
    const finalStep = await this.agencyFinalStepService.ensureFinalStep(agencyId as UUID);
    const steps = await this.stepRepository.findByAgency(agencyId);
    const sequence = steps
      .filter((step) => step.stepKind !== 'final' && step.stepKind !== 'fail')
      .sort((left, right) => left.order - right.order || left.name.localeCompare(right.name));

    await this.applySequence(
      agencyId,
      sequence.map((step) => step.id),
      finalStep.id,
    );

    await this.stepRepository.update({ id: finalStep.id, allowedNextStepIds: [] });
    for (const step of steps.filter((step) => step.stepKind === 'fail')) {
      await this.stepRepository.update({ id: step.id, allowedNextStepIds: [] });
    }
    this.logger.info(`Normalized sequential routes for agency ${agencyId}: ${sequence.length} executable steps`);
  }

  async moveBefore(agencyId: string, stepId: string, beforeStepId: string): Promise<void> {
    const finalStep = await this.agencyFinalStepService.ensureFinalStep(agencyId as UUID);
    const steps = await this.stepRepository.findByAgency(agencyId);
    const sequence = steps
      .filter((step) => step.stepKind !== 'final' && step.stepKind !== 'fail')
      .sort((left, right) => left.order - right.order || left.name.localeCompare(right.name));
    const sourceIndex = sequence.findIndex((step) => step.id === stepId);
    const targetIndex = sequence.findIndex((step) => step.id === beforeStepId);
    if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return;

    const [source] = sequence.splice(sourceIndex, 1);
    const updatedTargetIndex = sequence.findIndex((step) => step.id === beforeStepId);
    sequence.splice(updatedTargetIndex, 0, source);
    await this.applySequence(
      agencyId,
      sequence.map((step) => step.id),
      finalStep.id,
    );
  }

  private async applySequence(agencyId: string, stepIds: string[], finalStepId: string): Promise<void> {
    for (const [index, stepId] of stepIds.entries()) {
      const step = await this.stepRepository.findById(stepId);
      if (!step) continue;
      const nextStepId = stepIds[index + 1] ?? finalStepId;
      const alreadySequential = !step.parentId && step.order === index && step.allowedNextStepIds?.length === 1 && step.allowedNextStepIds[0] === nextStepId;
      if (alreadySequential) continue;
      await this.stepRepository.update({ id: step.id, parentId: null, order: index, allowedNextStepIds: [nextStepId] });
    }
    this.logger.info(`Applied sequential flow for agency ${agencyId}: ${stepIds.length} executable steps`);
  }
}
