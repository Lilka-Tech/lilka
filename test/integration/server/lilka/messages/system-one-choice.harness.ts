import type { ChoiceRequest } from '@/server/lilka/messages/outbound/adapters/typesafe-choice.codec';
import type { DecisionRequest } from '@/server/lilka/messages/outbound/adapters/typesafe-question.codec';

export type ProviderChoiceRequest = ChoiceRequest | DecisionRequest;

function questionId(request: ProviderChoiceRequest): string {
  return Object.keys(request.questions)[0]!;
}

export function chooseSurfaceStep(request: ProviderChoiceRequest, actionId: string) {
  return { answers: { [questionId(request)]: { type: 'choice', choice: actionId } } };
}

export function chooseSurfaceLabel(request: ProviderChoiceRequest, label: string) {
  const options = request.questions[questionId(request)]!.criteria;
  const selected = Object.entries(options).find(([, description]) => description === label || description.includes(label))?.[0];
  if (!selected) throw new Error(`Missing action ${label}: ${JSON.stringify(options)}`);
  return chooseSurfaceStep(request, selected);
}

export function chooseSurfaceResult(request: ProviderChoiceRequest) {
  const options = request.questions[questionId(request)]!.criteria;
  const selected = Object.keys(options)
    .filter((id) => id.startsWith('result:'))
    .at(-1)!;
  return chooseSurfaceStep(request, selected);
}
