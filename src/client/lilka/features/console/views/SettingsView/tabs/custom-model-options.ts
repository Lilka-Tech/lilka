export type CustomModelStepCandidate = {
  interactionKind?: string;
  executionSequence?: unknown[] | null;
  provider?: { name: string } | null;
};

export function isCustomModelStepEligible(model: CustomModelStepCandidate): boolean {
  return (
    model.interactionKind !== 'choice' && !model.executionSequence?.length && model.provider?.name !== 'lilka-free' && model.provider?.name !== 'custom-models'
  );
}
