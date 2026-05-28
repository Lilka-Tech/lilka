type StepBoundaryCandidate = {
  name: string;
  agentId?: string | null;
  subAgencyId?: string | null;
  agent?: unknown;
  subAgency?: unknown;
};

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
