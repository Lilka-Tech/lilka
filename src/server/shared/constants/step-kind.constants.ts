export const STEP_KINDS = ['normal', 'quality_gate', 'final'] as const;

export type StepKind = (typeof STEP_KINDS)[number];

export function isQualityGateStepKind(stepKind: StepKind | string | null | undefined): boolean {
  return stepKind === 'quality_gate';
}

export function isFinalStepKind(stepKind: StepKind | string | null | undefined): boolean {
  return stepKind === 'final';
}
