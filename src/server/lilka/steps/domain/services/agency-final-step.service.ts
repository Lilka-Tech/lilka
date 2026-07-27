import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import {
  AGENCY_FAIL_STEP_DESCRIPTION,
  AGENCY_FAIL_STEP_NAME,
  AGENCY_FAIL_STEP_ORDER,
  AGENCY_FINAL_STEP_DESCRIPTION,
  AGENCY_FINAL_STEP_NAME,
  AGENCY_FINAL_STEP_ORDER,
} from '@/server/shared/constants/agency-final-step.constants';
import { isFailStepKind } from '@/server/shared/constants/step-kind.constants';
import type { SharedAgencyStep } from '@/server/shared/types/agency.type';
import type { UUID } from '@/server/shared/types/uuid';
import { StepEntity } from '../entities/step.entity';
import { StepRepository } from '../repositories/step.repository';

@Injectable()
export class AgencyFinalStepService {
  constructor(
    @InjectPinoLogger(AgencyFinalStepService.name)
    private readonly logger: PinoLogger,
    private readonly stepRepository: StepRepository,
  ) {}

  resolveFinalStep(
    steps: Array<Pick<StepEntity | SharedAgencyStep, 'id' | 'name' | 'stepKind'>>,
  ): Pick<StepEntity | SharedAgencyStep, 'id' | 'name' | 'stepKind'> | null {
    return steps.find((step) => step.stepKind === 'final' || step.name.trim().toLowerCase() === AGENCY_FINAL_STEP_NAME.toLowerCase()) ?? null;
  }

  resolveFinalStepId(steps: Array<Pick<StepEntity | SharedAgencyStep, 'id' | 'name' | 'stepKind'>>): string | null {
    return this.resolveFinalStep(steps)?.id ?? null;
  }

  resolveFailStep(
    steps: Array<Pick<StepEntity | SharedAgencyStep, 'id' | 'name' | 'stepKind'>>,
  ): Pick<StepEntity | SharedAgencyStep, 'id' | 'name' | 'stepKind'> | null {
    return steps.find((step) => isFailStepKind(step.stepKind) || step.name.trim().toLowerCase() === AGENCY_FAIL_STEP_NAME.toLowerCase()) ?? null;
  }

  resolveFailStepId(steps: Array<Pick<StepEntity | SharedAgencyStep, 'id' | 'name' | 'stepKind'>>): string | null {
    return this.resolveFailStep(steps)?.id ?? null;
  }

  async ensureFinalStep(agencyId: UUID): Promise<StepEntity> {
    const steps = await this.stepRepository.findByAgency(agencyId);
    const existing = this.resolveFinalStep(steps);
    if (existing) {
      const matched = steps.find((step) => step.id === existing.id);
      if (matched && matched.stepKind !== 'final') {
        const updated = await this.stepRepository.update({ id: matched.id, stepKind: 'final' });
        if (updated) return updated;
      }
      return matched ?? (existing as StepEntity);
    }

    const maxOrder = steps.reduce((max, step) => Math.max(max, step.order ?? 0), 0);
    try {
      const created = await this.stepRepository.create({
        agencyId,
        name: AGENCY_FINAL_STEP_NAME,
        description: AGENCY_FINAL_STEP_DESCRIPTION,
        order: Math.max(maxOrder + 1, AGENCY_FINAL_STEP_ORDER),
        stepKind: 'final',
        allowedNextStepIds: [],
        maxRetries: 1,
      });
      this.logger.info(`Created mandatory final step for agency ${agencyId}: ${created.id}`);
      return created;
    } catch {
      // Race condition: another execution created the step concurrently
      const retrySteps = await this.stepRepository.findByAgency(agencyId);
      const retryExisting = this.resolveFinalStep(retrySteps);
      if (retryExisting) return retryExisting as StepEntity;
      throw new Error(`Failed to ensure final step for agency ${agencyId}`);
    }
  }

  async ensureFailStep(agencyId: UUID): Promise<StepEntity> {
    const steps = await this.stepRepository.findByAgency(agencyId);
    const existing = this.resolveFailStep(steps);
    if (existing) {
      const matched = steps.find((step) => step.id === existing.id);
      if (matched && matched.stepKind !== 'fail') {
        const updated = await this.stepRepository.update({ id: matched.id, stepKind: 'fail' });
        if (updated) return updated;
      }
      return matched ?? (existing as StepEntity);
    }

    const maxOrder = steps.reduce((max, step) => Math.max(max, step.order ?? 0), 0);
    try {
      const created = await this.stepRepository.create({
        agencyId,
        name: AGENCY_FAIL_STEP_NAME,
        description: AGENCY_FAIL_STEP_DESCRIPTION,
        order: Math.max(maxOrder + 1, AGENCY_FAIL_STEP_ORDER),
        stepKind: 'fail',
        allowedNextStepIds: [],
        maxRetries: 1,
      });
      this.logger.info(`Created mandatory fail step for agency ${agencyId}: ${created.id}`);
      return created;
    } catch {
      // Race condition: another execution created the step concurrently
      const retrySteps = await this.stepRepository.findByAgency(agencyId);
      const retryExisting = this.resolveFailStep(retrySteps);
      if (retryExisting) return retryExisting as StepEntity;
      throw new Error(`Failed to ensure fail step for agency ${agencyId}`);
    }
  }

  async ensureTerminalSteps(agencyId: UUID): Promise<{ finalStep: StepEntity; failStep: StepEntity }> {
    const finalStep = await this.ensureFinalStep(agencyId);
    const failStep = await this.ensureFailStep(agencyId);
    return { finalStep, failStep };
  }
}
