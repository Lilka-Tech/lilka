import { modelSupportsTextChat } from '@/shared/models/model-capabilities';

export type CustomModelStepCandidate = {
  interactionKind?: string;
  inputModalities?: string[] | null;
  outputModalities?: string[] | null;
  executionSequence?: unknown[] | null;
  routerConfig?: unknown | null;
  provider?: { name: string } | null;
};

export function isCustomModelStepEligible(model: CustomModelStepCandidate): boolean {
  return (
    modelSupportsTextChat(model) &&
    !model.routerConfig &&
    !model.executionSequence?.length &&
    model.provider?.name !== 'lilka-free' &&
    model.provider?.name !== 'custom-models'
  );
}
