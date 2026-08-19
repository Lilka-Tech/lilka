export const STEP_KINDS = ['normal', 'quality_gate', 'final', 'fail'] as const;

export type StepKind = (typeof STEP_KINDS)[number];

export function isQualityGateStepKind(stepKind: StepKind | string | null | undefined): boolean {
  return stepKind === 'quality_gate';
}

export function isFinalStepKind(stepKind: StepKind | string | null | undefined): boolean {
  return stepKind === 'final';
}

export function isFailStepKind(stepKind: StepKind | string | null | undefined): boolean {
  return stepKind === 'fail';
}

export function isTerminalStepKind(stepKind: StepKind | string | null | undefined): boolean {
  return stepKind === 'final' || stepKind === 'fail';
}

type OrderableStep = { id?: string; order: number; stepKind?: StepKind | string | null };

export function stepKindOrderRank(stepKind: StepKind | string | null | undefined): number {
  if (stepKind === 'final') return 1;
  if (stepKind === 'fail') return 2;
  return 0;
}

/** Executable steps always precede terminal destinations, including for legacy persisted orders. */
export function compareAgencySteps<T extends OrderableStep>(left: T, right: T): number {
  return stepKindOrderRank(left.stepKind) - stepKindOrderRank(right.stepKind) || left.order - right.order || (left.id ?? '').localeCompare(right.id ?? '');
}
