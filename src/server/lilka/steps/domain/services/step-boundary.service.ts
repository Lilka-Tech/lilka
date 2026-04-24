import type { StepEntity } from '../entities/step.entity';

type StepBoundaryCandidate = Pick<StepEntity, 'name'> & Partial<Pick<StepEntity, 'agentId' | 'subAgencyId' | 'agent' | 'subAgency'>>;

export class StepBoundaryService {
  static isBoundaryStep(step: StepBoundaryCandidate): boolean {
    const name = step.name.trim().toLowerCase();
    const hasExecutableTarget = Boolean(step.agentId || step.subAgencyId || step.agent || step.subAgency);
    return !hasExecutableTarget && (name === 'entrypoint' || name === 'output');
  }

  static filterBoundarySteps<T extends StepBoundaryCandidate>(steps: T[]): T[] {
    return steps.filter((step) => !StepBoundaryService.isBoundaryStep(step));
  }
}
