import type { ChoiceState } from './typesafe-choice.codec';

export type DecisionQuestion =
  | { kind: 'choice'; id: string; prompt: string; options: Array<{ id: string; description: string }> }
  | { kind: 'noul'; id: string; prompt: string; trueDescription?: string; falseDescription?: string }
  | { kind: 'score'; id: string; prompt: string; legend: Array<{ id: string; label: string; value: number }> };
export type DecisionAnswer =
  | { kind: 'choice'; selectedId: string; confidence?: number; probabilities?: Record<string, number> }
  | { kind: 'noul'; probabilityTrue: number }
  | { kind: 'score'; expected: number; confidence?: number; probabilities: Record<string, number> }
  | { kind: 'abstain' };

type WireQuestion =
  | { type: 'choice'; instructions: string; criteria: Record<string, string> }
  | { type: 'noul'; instructions: string; criteria: { true?: string; false?: string } }
  | { type: 'score'; instructions: string; criteria: string[] };
export type DecisionRequest = { model: string; state: ChoiceState; questions: Record<string, WireQuestion> };

const probability = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
const validId = (value: string) => /^[A-Za-z0-9_.:-]{1,128}$/.test(value);

export class TypeSafeQuestionCodec {
  encode(state: ChoiceState, question: DecisionQuestion, model: string): DecisionRequest {
    if (!model.trim() || !validId(question.id) || !question.prompt.trim()) throw new Error('Invalid decision question');
    let wire: WireQuestion;
    if (question.kind === 'choice') {
      if (question.options.length < 1 || question.options.length > 255) throw new Error('Choice requires 1 to 255 options');
      const criteria: Record<string, string> = {};
      for (const option of question.options) {
        if (!validId(option.id) || !option.description.trim() || Object.hasOwn(criteria, option.id)) throw new Error('Invalid choice option');
        criteria[option.id] = option.description;
      }
      wire = { type: 'choice', instructions: question.prompt, criteria };
    } else if (question.kind === 'noul') {
      wire = { type: 'noul', instructions: question.prompt, criteria: { ...(question.trueDescription ? { true: question.trueDescription } : {}), ...(question.falseDescription ? { false: question.falseDescription } : {}) } };
    } else if (question.kind === 'score') {
      if (question.legend.length < 2 || question.legend.length > 10) throw new Error('Score requires 2 to 10 levels');
      wire = { type: 'score', instructions: question.prompt, criteria: question.legend.map((level) => level.label) };
    } else throw new Error('Unsupported question kind');
    return { model, state, questions: { [question.id]: wire } };
  }

  decode(response: unknown, question: DecisionQuestion): DecisionAnswer {
    if (!response || typeof response !== 'object' || !('answers' in response) || typeof response.answers !== 'object' || !response.answers) {
      throw new Error('Decision answers missing');
    }
    const raw = (response.answers as Record<string, unknown>)[question.id];
    if (raw === null || raw === undefined) return { kind: 'abstain' };
    if (typeof raw !== 'object') throw new Error('Invalid decision answer');
    const answer = raw as Record<string, unknown>;
    if (answer.type !== question.kind) throw new Error('Unexpected decision answer kind');
    if (question.kind === 'noul') {
      if (!probability(answer.noul)) throw new Error('Invalid Noul probability');
      return { kind: 'noul', probabilityTrue: answer.noul };
    }
    if (answer.confidence !== undefined && !probability(answer.confidence)) throw new Error('Invalid decision confidence');
    if (question.kind === 'choice') {
      if (typeof answer.choice !== 'string' || !question.options.some((option) => option.id === answer.choice)) throw new Error('Choice answer was not offered');
      const probabilities = this.probabilities(answer.probabilities, question.options.map((option) => option.id));
      return { kind: 'choice', selectedId: answer.choice, ...(answer.confidence !== undefined ? { confidence: answer.confidence as number } : {}), ...(probabilities ? { probabilities } : {}) };
    }
    if (typeof answer.score !== 'number' || !Number.isFinite(answer.score) || answer.score < 0 || answer.score > question.legend.length - 1) {
      throw new Error('Invalid Score value');
    }
    const probabilities = this.probabilities(answer.probabilities, question.legend.map((_, index) => String(index)));
    if (!probabilities) throw new Error('Score probabilities missing');
    return { kind: 'score', expected: answer.score, ...(answer.confidence !== undefined ? { confidence: answer.confidence as number } : {}), probabilities };
  }

  private probabilities(raw: unknown, expectedKeys: string[]): Record<string, number> | undefined {
    if (raw === undefined) return undefined;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid decision probabilities');
    const values = raw as Record<string, unknown>;
    if (Object.keys(values).length !== expectedKeys.length || expectedKeys.some((key) => !probability(values[key]))) {
      throw new Error('Invalid decision probabilities');
    }
    return values as Record<string, number>;
  }
}
