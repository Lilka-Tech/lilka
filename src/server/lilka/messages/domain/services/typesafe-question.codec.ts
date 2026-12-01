import type { DecisionAnswer } from '@/server/shared/types/decision-graph';
import type { ChoiceState } from './typesafe-choice.codec';

export type DecisionQuestion =
  | {
      kind: 'choice';
      id: string;
      prompt: string;
      options: Array<{ id: string; description: string }>;
    }
  | {
      kind: 'noul';
      id: string;
      prompt: string;
      trueDescription?: string;
      falseDescription?: string;
    }
  | {
      kind: 'score';
      id: string;
      prompt: string;
      legend: Array<{ id: string; label: string; value: number }>;
    };

type WireQuestion =
  | { type: 'choice'; instructions: string; criteria: Record<string, string> }
  | {
      type: 'noul';
      instructions: string;
      criteria: { true?: string; false?: string };
    }
  | { type: 'score'; instructions: string; criteria: string[] };
export type DecisionRequest = {
  model: string;
  state: ChoiceState;
  questions: Record<string, WireQuestion>;
};

const probability = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
const validId = (value: string) => /^[A-Za-z0-9_.:-]{1,128}$/.test(value);

function encodeChoice(question: Extract<DecisionQuestion, { kind: 'choice' }>): WireQuestion {
  if (question.options.length < 1 || question.options.length > 255) throw new Error('Choice requires 1 to 255 options');
  const criteria: Record<string, string> = {};
  for (const option of question.options) {
    if (!validId(option.id) || !option.description.trim() || Object.hasOwn(criteria, option.id)) throw new Error('Invalid choice option');
    criteria[option.id] = option.description;
  }
  return { type: 'choice', instructions: question.prompt, criteria };
}

function encodeQuestion(question: DecisionQuestion): WireQuestion {
  if (question.kind === 'choice') return encodeChoice(question);
  if (question.kind === 'noul')
    return {
      type: 'noul',
      instructions: question.prompt,
      // Providers such as Laya reject a Noul without criteria, so both sides are always described.
      criteria: {
        true: question.trueDescription || 'Yes',
        false: question.falseDescription || 'No',
      },
    };
  if (question.kind === 'score') {
    if (question.legend.length < 2 || question.legend.length > 10) throw new Error('Score requires 2 to 10 levels');
    return {
      type: 'score',
      instructions: question.prompt,
      criteria: question.legend.map((level) => level.label),
    };
  }
  throw new Error('Unsupported question kind');
}

function probabilities(raw: unknown, expectedKeys: string[]): Record<string, number> | undefined {
  if (raw === undefined) return undefined;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid decision probabilities');
  const values = raw as Record<string, unknown>;
  if (Object.keys(values).length !== expectedKeys.length || expectedKeys.some((key) => !probability(values[key])))
    throw new Error('Invalid decision probabilities');
  return values as Record<string, number>;
}

/** Reads any well-formed probabilities over the offered options, never throwing (partial or extra keys are simply ignored). */
function offeredProbabilities(raw: unknown, offeredIds: Set<string>): Record<string, number> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const entries = Object.entries(raw as Record<string, unknown>).filter(([id, value]) => offeredIds.has(id) && probability(value));
  return entries.length ? (Object.fromEntries(entries) as Record<string, number>) : undefined;
}

/** Highest-probability offered option, breaking ties by first-offered order for determinism. */
function argmaxChoice(distribution: Record<string, number>, offeredIds: string[]): string | undefined {
  let best: string | undefined;
  let bestValue = Number.NEGATIVE_INFINITY;
  for (const id of offeredIds) {
    const value = distribution[id];
    if (typeof value === 'number' && value > bestValue) {
      best = id;
      bestValue = value;
    }
  }
  return best;
}

function decodeChoice(answer: Record<string, unknown>, question: Extract<DecisionQuestion, { kind: 'choice' }>): DecisionAnswer {
  const offeredIds = question.options.map((option) => option.id);
  const distribution = offeredProbabilities(answer.probabilities, new Set(offeredIds));
  // Prefer an explicit, offered choice; otherwise route by the highest-probability offered candidate.
  const selectedId =
    typeof answer.choice === 'string' && offeredIds.includes(answer.choice) ? answer.choice : distribution ? argmaxChoice(distribution, offeredIds) : undefined;
  if (selectedId === undefined) {
    // A malformed explicit choice (present but not offered) is still a hard error; a missing choice with no usable
    // probabilities falls through to abstain at the caller.
    if (answer.choice !== undefined) throw new Error('Choice answer was not offered');
    return { kind: 'abstain' };
  }
  return {
    kind: 'choice',
    selectedId,
    ...(answer.confidence !== undefined ? { confidence: answer.confidence as number } : {}),
    ...(distribution ? { probabilities: distribution } : {}),
  };
}

function decodeScore(answer: Record<string, unknown>, question: Extract<DecisionQuestion, { kind: 'score' }>): DecisionAnswer {
  if (typeof answer.score !== 'number' || !Number.isFinite(answer.score) || answer.score < 0 || answer.score > question.legend.length - 1)
    throw new Error('Invalid Score value');
  const distribution = probabilities(
    answer.probabilities,
    question.legend.map((_, index) => String(index)),
  );
  if (!distribution) throw new Error('Score probabilities missing');
  return {
    kind: 'score',
    expected: answer.score,
    ...(answer.confidence !== undefined ? { confidence: answer.confidence as number } : {}),
    probabilities: distribution,
  };
}

function readAnswer(response: unknown, questionId: string): Record<string, unknown> | null {
  if (!response || typeof response !== 'object' || !('answers' in response) || typeof response.answers !== 'object' || !response.answers)
    throw new Error('Decision answers missing');
  const raw = (response.answers as Record<string, unknown>)[questionId];
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'object') throw new Error('Invalid decision answer');
  return raw as Record<string, unknown>;
}

export class TypeSafeQuestionCodec {
  encode(state: ChoiceState, question: DecisionQuestion, model: string): DecisionRequest {
    if (!model.trim() || !validId(question.id) || !question.prompt.trim()) throw new Error('Invalid decision question');
    return {
      model,
      state,
      questions: { [question.id]: encodeQuestion(question) },
    };
  }

  /**
   * Encodes N sub-questions (a `group` node's members, of MIXED types) into ONE
   * request whose `questions` map is keyed by member id. Reuses `encodeQuestion`
   * per member and never changes the `state` shape — the whole group is a SINGLE
   * provider call. Duplicate/invalid member ids throw so the caller fails visibly.
   */
  encodeMany(state: ChoiceState, questions: DecisionQuestion[], model: string): DecisionRequest {
    if (!model.trim()) throw new Error('Invalid decision question');
    if (questions.length < 1) throw new Error('Group requires at least one question');
    const encoded: Record<string, WireQuestion> = {};
    for (const question of questions) {
      if (!validId(question.id) || !question.prompt.trim()) throw new Error('Invalid decision question');
      if (Object.hasOwn(encoded, question.id)) throw new Error('Duplicate group member id');
      encoded[question.id] = encodeQuestion(question);
    }
    return { model, state, questions: encoded };
  }

  decode(response: unknown, question: DecisionQuestion): DecisionAnswer {
    const answer = readAnswer(response, question.id);
    if (!answer) return { kind: 'abstain' };
    return decodeAnswer(answer, question);
  }

  /**
   * Decodes ONE provider response into a per-member answer map for a group. Reuses
   * the single-question `decode` path per member; a member absent from `answers`
   * (or explicitly null) decodes to `{ kind: 'abstain' }` for that member alone, so
   * a partial response never fails the whole group.
   */
  decodeMany(response: unknown, questions: DecisionQuestion[]): Record<string, DecisionAnswer> {
    const answers: Record<string, DecisionAnswer> = {};
    for (const question of questions) {
      const raw = readAnswer(response, question.id);
      answers[question.id] = raw ? decodeAnswer(raw, question) : { kind: 'abstain' };
    }
    return answers;
  }
}

function decodeAnswer(answer: Record<string, unknown>, question: DecisionQuestion): DecisionAnswer {
  if (answer.type !== question.kind) throw new Error('Unexpected decision answer kind');
  if (question.kind === 'noul') {
    if (!probability(answer.noul)) throw new Error('Invalid Noul probability');
    return { kind: 'noul', probabilityTrue: answer.noul };
  }
  if (answer.confidence !== undefined && !probability(answer.confidence)) throw new Error('Invalid decision confidence');
  if (question.kind === 'choice') return decodeChoice(answer, question);
  if (question.kind === 'score') return decodeScore(answer, question);
  throw new Error('Unsupported question kind');
}
