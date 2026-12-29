import type {
  DotAgentsBatchAnswer,
  DotAgentsBatchQuestion,
  DotAgentsChoiceDecisionResult,
  DotAgentsDecisionOption,
  DotAgentsPredicateDecisionResult,
  DotAgentsScoreDecisionResult,
  DotAgentsScoreLevel,
} from '@/shared/dotagents-sdk';

export interface ZeroShotClassificationOutput {
  readonly sequence: string;
  readonly labels: readonly string[];
  readonly scores: readonly number[];
}

export function formatDecisionSequence(state: string | Record<string, unknown>, prompt: string): string {
  const serializedState = typeof state === 'string' ? state.trim() : JSON.stringify(state);
  const trimmedPrompt = prompt.trim();
  if (!serializedState) return trimmedPrompt;
  if (!trimmedPrompt) return serializedState;
  return `${serializedState}\n\nQuestion: ${trimmedPrompt}`;
}

function scoreMapFromOutput(output: ZeroShotClassificationOutput): Map<string, number> {
  const map = new Map<string, number>();
  for (let i = 0; i < output.labels.length; i++) {
    const label = output.labels[i];
    const score = output.scores[i];
    if (typeof label === 'string' && typeof score === 'number' && Number.isFinite(score)) {
      map.set(label, score);
    }
  }
  return map;
}

export function buildPredicateLabels(
  trueDescription?: string,
  falseDescription?: string,
): {
  trueLabel: string;
  falseLabel: string;
  labels: [string, string];
} {
  const trueLabel = trueDescription?.trim() || 'yes, true';
  const rawFalse = falseDescription?.trim() || 'no, false';
  const falseLabel = rawFalse === trueLabel ? 'no, false' : rawFalse;
  return { trueLabel, falseLabel, labels: [trueLabel, falseLabel] };
}

export function decodePredicateFromZeroShot(output: ZeroShotClassificationOutput, trueLabel: string, falseLabel: string): DotAgentsPredicateDecisionResult {
  const byLabel = scoreMapFromOutput(output);
  const pTrue = byLabel.get(trueLabel) ?? 0.5;
  const pFalse = byLabel.get(falseLabel) ?? 1 - pTrue;
  const total = pTrue + pFalse;
  const probability = total > 0 ? pTrue / total : 0.5;
  const confidence = Math.abs(probability - 0.5) * 2;
  return {
    value: probability >= 0.5,
    probability: Number(probability.toFixed(6)),
    confidence: Number(confidence.toFixed(6)),
  };
}

export function buildChoiceLabelMap(options: readonly DotAgentsDecisionOption[]): {
  labels: string[];
  labelToId: Map<string, string>;
} {
  const labels: string[] = [];
  const labelToId = new Map<string, string>();
  const used = new Set<string>();
  for (const option of options) {
    const base = option.description?.trim() ? `${option.id}: ${option.description.trim()}` : option.id;
    let label = base;
    let suffix = 2;
    while (used.has(label)) {
      label = `${base} (${suffix++})`;
    }
    used.add(label);
    labels.push(label);
    labelToId.set(label, option.id);
  }
  return { labels, labelToId };
}

export function decodeChoiceFromZeroShot<TId extends string>(
  output: ZeroShotClassificationOutput,
  labelToId: ReadonlyMap<string, string>,
): DotAgentsChoiceDecisionResult<TId> {
  const probabilities: Partial<Record<TId, number>> = {};
  let bestId: TId | null = null;
  let bestProb = -1;

  for (let i = 0; i < output.labels.length; i++) {
    const label = output.labels[i];
    const score = output.scores[i];
    const optionId = labelToId.get(label);
    if (!optionId || typeof score !== 'number' || !Number.isFinite(score)) continue;
    probabilities[optionId as TId] = Number(score.toFixed(6));
    if (score > bestProb) {
      bestProb = score;
      bestId = optionId as TId;
    }
  }

  return {
    selectedId: bestId,
    abstained: bestId === null,
    ...(bestProb >= 0 ? { confidence: Number(bestProb.toFixed(6)) } : {}),
    probabilities,
  };
}

export function buildScoreLabelMap(legend: readonly DotAgentsScoreLevel[]): {
  labels: string[];
  labelToValue: Map<string, number>;
} {
  const labels: string[] = [];
  const labelToValue = new Map<string, number>();
  const used = new Set<string>();
  for (const level of legend) {
    const base = level.label?.trim() ? `${level.value}: ${level.label.trim()}` : String(level.value);
    let label = base;
    let suffix = 2;
    while (used.has(label)) {
      label = `${base} (${suffix++})`;
    }
    used.add(label);
    labels.push(label);
    labelToValue.set(label, level.value);
  }
  return { labels, labelToValue };
}

export function decodeScoreFromZeroShot(output: ZeroShotClassificationOutput, labelToValue: ReadonlyMap<string, number>): DotAgentsScoreDecisionResult {
  const probabilities: Record<string, number> = {};
  let weightedSum = 0;
  let totalProb = 0;
  let maxProb = 0;

  for (let i = 0; i < output.labels.length; i++) {
    const label = output.labels[i];
    const score = output.scores[i];
    const value = labelToValue.get(label);
    if (value === undefined || typeof score !== 'number' || !Number.isFinite(score)) continue;
    probabilities[String(value)] = Number(score.toFixed(6));
    weightedSum += value * score;
    totalProb += score;
    if (score > maxProb) maxProb = score;
  }

  const expected = totalProb > 0 ? weightedSum / totalProb : 0;
  return {
    expected: Number(expected.toFixed(6)),
    confidence: Number(maxProb.toFixed(6)),
    probabilities,
  };
}

export async function runBatchZeroShotQuestions(
  state: string | Record<string, unknown>,
  questions: readonly DotAgentsBatchQuestion[],
  classify: (sequence: string, labels: string[]) => Promise<ZeroShotClassificationOutput>,
): Promise<Record<string, DotAgentsBatchAnswer>> {
  const answers: Record<string, DotAgentsBatchAnswer> = {};
  for (const question of questions) {
    const sequence = formatDecisionSequence(state, question.prompt);
    if (question.kind === 'predicate') {
      const { trueLabel, falseLabel, labels } = buildPredicateLabels(question.trueDescription, question.falseDescription);
      const output = await classify(sequence, labels);
      answers[question.id] = { kind: 'predicate', ...decodePredicateFromZeroShot(output, trueLabel, falseLabel) };
      continue;
    }
    if (question.kind === 'choice') {
      if (question.options.length === 0) {
        answers[question.id] = { kind: 'abstain' };
        continue;
      }
      const { labels, labelToId } = buildChoiceLabelMap(question.options);
      const output = await classify(sequence, labels);
      answers[question.id] = { kind: 'choice', ...decodeChoiceFromZeroShot<string>(output, labelToId) };
      continue;
    }
    if (question.legend.length === 0) {
      answers[question.id] = { kind: 'abstain' };
      continue;
    }
    const { labels, labelToValue } = buildScoreLabelMap(question.legend);
    const output = await classify(sequence, labels);
    answers[question.id] = { kind: 'score', ...decodeScoreFromZeroShot(output, labelToValue) };
  }
  return answers;
}
