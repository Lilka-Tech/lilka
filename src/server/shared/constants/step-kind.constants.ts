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
