import type { ModelEntity } from '../entities/model.entity';

export type DecisionQuestionKind = 'choice' | 'noul' | 'score';
const kinds: DecisionQuestionKind[] = ['choice', 'noul', 'score'];

/** Model metadata is provider-neutral; absent metadata preserves legacy Choice models. */
export function decisionQuestionKindsFor(model: Pick<ModelEntity, 'interactionKind' | 'outputModalities'>): DecisionQuestionKind[] {
  const declared = kinds.filter((kind) => model.outputModalities?.includes(`decision:${kind}`));
  return declared.length ? declared : model.interactionKind === 'choice' ? ['choice'] : [];
}
