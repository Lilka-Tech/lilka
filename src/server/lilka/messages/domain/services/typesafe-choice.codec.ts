export type ChoiceCandidate = { id: string; description: string };
export type ChoiceState = string | Record<string, unknown> | unknown[];
export type ChoiceRequest = {
  model: string;
  state: ChoiceState;
  questions: Record<string, { type: 'choice'; instructions: string; criteria: Record<string, string> }>;
};
export type ChoiceSelection = { id: string; confidence?: number; probabilities?: Record<string, number> };

export class TypeSafeChoiceCodec {
  encodeNextAction(state: ChoiceState, candidates: ChoiceCandidate[], model: string): ChoiceRequest {
    return this.encode(state, 'next_action', 'Choose the next action that best serves the user request.', candidates, model);
  }

  decodeNextAction(response: unknown, candidates: ChoiceCandidate[]): ChoiceSelection {
    return this.decode(response, 'next_action', candidates);
  }

  encodeFollowUpChoice(state: ChoiceState, kind: 'target' | 'argument', candidates: ChoiceCandidate[], model: string, argumentName?: string): ChoiceRequest {
    const questionId = this.followUpId(kind, argumentName);
    return this.encode(state, questionId, kind === 'target' ? 'Choose the target.' : `Choose the value for ${argumentName}.`, candidates, model);
  }

  decodeFollowUpChoice(response: unknown, kind: 'target' | 'argument', candidates: ChoiceCandidate[], argumentName?: string): ChoiceSelection {
    return this.decode(response, this.followUpId(kind, argumentName), candidates);
  }

  private encode(state: ChoiceState, questionId: string, instructions: string, candidates: ChoiceCandidate[], model: string): ChoiceRequest {
    if (!model.trim()) throw new Error('Choice model is required');
    if (!candidates.length || candidates.length > 255) throw new Error('Choice candidates must contain 1 to 255 entries');
    const criteria: Record<string, string> = {};
    for (const candidate of candidates) {
      if (!/^[A-Za-z0-9_.:-]{1,128}$/.test(candidate.id) || !candidate.description.trim() || candidate.description.length > 1000) {
        throw new Error('Invalid choice candidate');
      }
      if (Object.hasOwn(criteria, candidate.id)) throw new Error('Duplicate choice candidate ID');
      criteria[candidate.id] = candidate.description;
    }
    return { model, state, questions: { [questionId]: { type: 'choice', instructions, criteria } } };
  }

  private decode(response: unknown, questionId: string, candidates: ChoiceCandidate[]): ChoiceSelection {
    if (!response || typeof response !== 'object') throw new Error('Invalid choice response');
    const answers = (response as { answers?: unknown }).answers;
    if (!answers || typeof answers !== 'object') throw new Error('Choice answer is missing');
    const answer = (answers as Record<string, unknown>)[questionId];
    if (!answer || typeof answer !== 'object') throw new Error('Choice answer is missing');
    const { type, choice, confidence, probabilities } = answer as Record<string, unknown>;
    if (type !== 'choice' || typeof choice !== 'string' || !candidates.some((candidate) => candidate.id === choice)) {
      throw new Error('Choice answer was not offered');
    }
    return {
      id: choice,
      ...(typeof confidence === 'number' && Number.isFinite(confidence) ? { confidence } : {}),
      ...(probabilities && typeof probabilities === 'object' && !Array.isArray(probabilities)
        ? { probabilities: probabilities as Record<string, number> }
        : {}),
    };
  }

  private followUpId(kind: 'target' | 'argument', argumentName?: string): string {
    if (kind === 'target') return 'target';
    if (!argumentName || !/^[A-Za-z0-9_.:-]{1,128}$/.test(argumentName)) throw new Error('Argument name is required');
    return `argument:${argumentName}`;
  }
}
