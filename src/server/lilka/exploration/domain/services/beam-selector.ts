import type { DecisionAnswer } from '@/server/shared/types/decision-graph';
import type { ExplorationOptionItem, ExplorationParameterBeamConfig } from '../contracts/exploration-pack.contract';

export const SKIP_OPTION_ID = '__skip__' as const;

export interface WireOptionEntry {
  readonly wireId: string;
  readonly option: ExplorationOptionItem;
}

export interface SelectedOptionValue {
  readonly wireId: string;
  readonly value: unknown;
  readonly label: string;
  readonly probability: number;
  readonly skipped: boolean;
}

function makeSkipSelection(answer: Extract<DecisionAnswer, { kind: 'choice' }>): SelectedOptionValue {
  return {
    wireId: SKIP_OPTION_ID,
    value: undefined,
    label: 'skip',
    probability: answer.probabilities?.[SKIP_OPTION_ID] ?? answer.confidence ?? 1,
    skipped: true,
  };
}

function toSelectedValue(entry: WireOptionEntry, probability: number): SelectedOptionValue {
  return {
    wireId: entry.wireId,
    value: entry.option.value,
    label: entry.option.label,
    probability,
    skipped: false,
  };
}

/**
 * Selects the top option from a JEV choice answer.
 */
export function selectSingleOption(
  answer: DecisionAnswer | undefined,
  wireOptions: readonly WireOptionEntry[],
  allowSkip: boolean,
): SelectedOptionValue | null {
  if (!answer || answer.kind !== 'choice') return null;
  if (allowSkip && answer.selectedId === SKIP_OPTION_ID) return makeSkipSelection(answer);
  const matched = wireOptions.find((entry) => entry.wireId === answer.selectedId);
  if (!matched) return null;
  return toSelectedValue(matched, answer.probabilities?.[matched.wireId] ?? answer.confidence ?? 1);
}

function seedExplicitBeamSelection(
  ranked: ReadonlyArray<{ entry: WireOptionEntry; probability: number }>,
  answer: Extract<DecisionAnswer, { kind: 'choice' }>,
): SelectedOptionValue[] {
  const explicit = ranked.find((item) => item.entry.wireId === answer.selectedId);
  return explicit ? [toSelectedValue(explicit.entry, explicit.probability || answer.confidence || 1)] : [];
}

function pickTopBeamCandidates(
  ranked: ReadonlyArray<{ entry: WireOptionEntry; probability: number }>,
  answer: Extract<DecisionAnswer, { kind: 'choice' }>,
  beam: ExplorationParameterBeamConfig,
): SelectedOptionValue[] {
  const maxFanOut = Math.max(1, beam.maxFanOut);
  const selected = seedExplicitBeamSelection(ranked, answer);
  const chosenIds = new Set(selected.map((s) => s.wireId));

  for (const candidate of ranked) {
    if (selected.length >= maxFanOut) break;
    if (chosenIds.has(candidate.entry.wireId) || candidate.probability < beam.minProbability) continue;
    selected.push(toSelectedValue(candidate.entry, candidate.probability));
    chosenIds.add(candidate.entry.wireId);
  }

  return selected.length > 0 || !ranked[0] ? selected : [toSelectedValue(ranked[0].entry, ranked[0].probability)];
}

/**
 * Selects Top-K options using JEV's calibrated probability distribution (`probabilities`).
 */
export function selectBeamOptions(
  answer: DecisionAnswer | undefined,
  wireOptions: readonly WireOptionEntry[],
  beam: ExplorationParameterBeamConfig,
  allowSkip: boolean,
): SelectedOptionValue[] {
  if (!answer || answer.kind !== 'choice') return [];
  if (allowSkip && answer.selectedId === SKIP_OPTION_ID) return [makeSkipSelection(answer)];

  const distribution = answer.probabilities;
  if (!distribution || Object.keys(distribution).length === 0) {
    const single = selectSingleOption(answer, wireOptions, allowSkip);
    return single ? [single] : [];
  }

  const ranked = wireOptions
    .map((entry, index) => ({ entry, index, probability: distribution[entry.wireId] ?? 0 }))
    .sort((a, b) => b.probability - a.probability || a.index - b.index);
  return pickTopBeamCandidates(ranked, answer, beam);
}

export interface BeamArgAssignment {
  readonly args: Record<string, unknown>;
  readonly jointProbability: number;
}

/**
 * Expands per-parameter beam selections into concrete argument objects, ordered by
 * descending joint probability and capped at `maxTotalFanOut`.
 */
export function expandBeamCombinations(
  perParamChoices: ReadonlyArray<{ readonly name: string; readonly selections: readonly SelectedOptionValue[] }>,
  maxTotalFanOut: number,
): BeamArgAssignment[] {
  let combinations: BeamArgAssignment[] = [{ args: {}, jointProbability: 1 }];
  for (const param of perParamChoices) {
    if (param.selections.length === 0) continue;
    const next: BeamArgAssignment[] = [];
    for (const combo of combinations) {
      for (const selection of param.selections) {
        const nextArgs = selection.skipped ? { ...combo.args } : { ...combo.args, [param.name]: selection.value };
        next.push({ args: nextArgs, jointProbability: combo.jointProbability * Math.max(selection.probability, 0.001) });
      }
    }
    next.sort((a, b) => b.jointProbability - a.jointProbability);
    combinations = next.slice(0, Math.max(1, maxTotalFanOut * 2));
  }
  combinations.sort((a, b) => b.jointProbability - a.jointProbability);
  return combinations.slice(0, Math.max(1, maxTotalFanOut));
}
