export type CustomModelStepCandidate = {
  interactionKind?: string;
  executionSequence?: unknown[] | null;
  routerConfig?: unknown | null;
  provider?: { name: string } | null;
};

export function isCustomModelStepEligible(model: CustomModelStepCandidate): boolean {
  return (
    (!model.interactionKind || model.interactionKind === 'generative') &&
    !model.routerConfig &&
    !model.executionSequence?.length &&
    model.provider?.name !== 'lilka-free' &&
    model.provider?.name !== 'custom-models'
  );
}
