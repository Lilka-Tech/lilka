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

  classifyTerminalStep(step: Pick<StepEntity | SharedAgencyStep, 'name' | 'stepKind'>): 'final' | 'fail' | null {
    const name = step.name.trim().toLowerCase();
    if (step.stepKind === 'final' || name === AGENCY_FINAL_STEP_NAME.toLowerCase()) return 'final';
    if (isFailStepKind(step.stepKind) || name === AGENCY_FAIL_STEP_NAME.toLowerCase()) return 'fail';
    return null;
  }

  resolveFinalStep(
    steps: Array<Pick<StepEntity | SharedAgencyStep, 'id' | 'name' | 'stepKind'>>,
  ): Pick<StepEntity | SharedAgencyStep, 'id' | 'name' | 'stepKind'> | null {
    return steps.find((step) => this.classifyTerminalStep(step) === 'final') ?? null;
  }

  resolveFinalStepId(steps: Array<Pick<StepEntity | SharedAgencyStep, 'id' | 'name' | 'stepKind'>>): string | null {
    return this.resolveFinalStep(steps)?.id ?? null;
  }

  resolveFailStep(
    steps: Array<Pick<StepEntity | SharedAgencyStep, 'id' | 'name' | 'stepKind'>>,
  ): Pick<StepEntity | SharedAgencyStep, 'id' | 'name' | 'stepKind'> | null {
    return steps.find((step) => this.classifyTerminalStep(step) === 'fail') ?? null;
  }

  resolveFailStepId(steps: Array<Pick<StepEntity | SharedAgencyStep, 'id' | 'name' | 'stepKind'>>): string | null {
    return this.resolveFailStep(steps)?.id ?? null;
  }

  async ensureFinalStep(agencyId: UUID): Promise<StepEntity> {
    const steps = await this.stepRepository.findByAgency(agencyId);
    const existing = this.resolveFinalStep(steps);
    if (existing) {
      const matched = steps.find((step) => step.id === existing.id);
      if (matched && (matched.stepKind !== 'final' || matched.order !== AGENCY_FINAL_STEP_ORDER || matched.parentId != null)) {
        const updated = await this.stepRepository.update({ id: matched.id, stepKind: 'final', order: AGENCY_FINAL_STEP_ORDER, parentId: null });
        if (updated) return updated;
      }
      return matched ?? (existing as StepEntity);
    }

    try {
      const created = await this.stepRepository.create({
        agencyId,
        name: AGENCY_FINAL_STEP_NAME,
        description: AGENCY_FINAL_STEP_DESCRIPTION,
        order: AGENCY_FINAL_STEP_ORDER,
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
      if (retryExisting) return this.ensureFinalStep(agencyId);
      throw new Error(`Failed to ensure final step for agency ${agencyId}`);
    }
  }

  async ensureFailStep(agencyId: UUID): Promise<StepEntity> {
    const steps = await this.stepRepository.findByAgency(agencyId);
    const existing = this.resolveFailStep(steps);
    if (existing) {
      const matched = steps.find((step) => step.id === existing.id);
      if (matched && (matched.stepKind !== 'fail' || matched.order !== AGENCY_FAIL_STEP_ORDER || matched.parentId != null)) {
        const updated = await this.stepRepository.update({ id: matched.id, stepKind: 'fail', order: AGENCY_FAIL_STEP_ORDER, parentId: null });
        if (updated) return updated;
      }
      return matched ?? (existing as StepEntity);
    }

    try {
      const created = await this.stepRepository.create({
        agencyId,
        name: AGENCY_FAIL_STEP_NAME,
        description: AGENCY_FAIL_STEP_DESCRIPTION,
        order: AGENCY_FAIL_STEP_ORDER,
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
      if (retryExisting) return this.ensureFailStep(agencyId);
      throw new Error(`Failed to ensure fail step for agency ${agencyId}`);
    }
  }

  async ensureTerminalSteps(agencyId: UUID): Promise<{ finalStep: StepEntity; failStep: StepEntity }> {
    return this.stepRepository.runInTransaction(async (repository) => {
      const service = repository === this.stepRepository ? this : new AgencyFinalStepService(this.logger, repository);
      await service.ensureFinalStep(agencyId);
      await service.ensureFailStep(agencyId);
      const finalStep = await service.convergeTerminalDuplicates(agencyId, 'final');
      const failStep = await service.convergeTerminalDuplicates(agencyId, 'fail');
      return { finalStep, failStep };
    });
  }

  private async convergeTerminalDuplicates(agencyId: UUID, kind: 'final' | 'fail'): Promise<StepEntity> {
    const steps = await this.stepRepository.findByAgency(agencyId);
    const matches = steps
      .filter((step) => (kind === 'final' ? this.resolveFinalStep([step]) : this.resolveFailStep([step])))
      .sort((left, right) => left.id.localeCompare(right.id));
    const canonical = matches[0];
    if (!canonical) throw new Error(`Missing ${kind} step after ensure for agency ${agencyId}`);

    const canonicalOrder = kind === 'final' ? AGENCY_FINAL_STEP_ORDER : AGENCY_FAIL_STEP_ORDER;
    const canonicalKind = kind;
    const normalized =
      canonical.stepKind !== canonicalKind || canonical.order !== canonicalOrder || canonical.parentId != null
        ? await this.stepRepository.update({ id: canonical.id, stepKind: canonicalKind, order: canonicalOrder, parentId: null })
        : canonical;
    if (!normalized) throw new Error(`Failed to normalize canonical ${kind} step ${canonical.id}`);

    const duplicates = matches.slice(1);
    if (duplicates.length === 0) return normalized;
    const duplicateIds = new Set(duplicates.map((step) => step.id));
    for (const step of steps) {
      if (!(step.allowedNextStepIds ?? []).some((id) => duplicateIds.has(id as UUID))) continue;
      const allowedNextStepIds = [...new Set((step.allowedNextStepIds ?? []).map((id) => (duplicateIds.has(id as UUID) ? canonical.id : id)))];
      await this.stepRepository.update({ id: step.id, allowedNextStepIds });
    }
    const safelyRemapped = await this.stepRepository.remapStepReferences([...duplicateIds], canonical.id);
    if (!safelyRemapped) {
      this.logger.warn(
        { agencyId, kind, canonicalId: canonical.id, duplicateIds: [...duplicateIds] },
        'Retained duplicate terminal steps because durable reference remapping is unavailable',
      );
      return normalized;
    }
    for (const duplicate of duplicates) await this.stepRepository.delete(duplicate.id);
    this.logger.warn({ agencyId, kind, canonicalId: canonical.id, duplicateIds: [...duplicateIds] }, 'Converged duplicate terminal steps');
    return (await this.stepRepository.findById(canonical.id)) ?? normalized;
  }
}
