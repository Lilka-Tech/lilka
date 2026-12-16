import { Injectable } from '@nestjs/common';
import type { ExplorationSelectionStrategy } from '@/server/shared/types/decision-exploration';
import type { DecisionAnswer } from '@/server/shared/types/decision-graph';
import type {
  DecisionClientContract,
  ExplorationDecisionModelDescriptor,
  ExplorationDecisionOption,
  ExplorationDecisionQuestion,
} from '../contracts/decision-client.contract';
import type {
  ExplorationOptionItem,
  ExplorationParameterSpec,
  ExplorationRuntimeContext,
  ExplorationToolDefinition,
} from '../contracts/exploration-pack.contract';
import {
  type BeamArgAssignment,
  expandBeamCombinations,
  type SelectedOptionValue,
  SKIP_OPTION_ID,
  selectBeamOptions,
  selectSingleOption,
  type WireOptionEntry,
} from './beam-selector';

export const MAX_WIRE_CHOICE_OPTIONS = 255;
const SHARD_PAYLOAD_SIZE = 236;
const MAX_PINNED_PER_SHARD = 15;
const SHARD_CONCURRENCY = 4;
const MAX_BATCH_SCORED_OPTIONS = 24;
const BATCH_SCORE_LEGEND = [
  { id: 's0', label: '0 - Irrelevant to the objective', value: 0 },
  { id: 's1', label: '1 - Weakly related', value: 1 },
  { id: 's2', label: '2 - Moderately relevant', value: 2 },
  { id: 's3', label: '3 - Strongly relevant', value: 3 },
  { id: 's4', label: '4 - Critical direct match', value: 4 },
] as const;

export interface CompiledChoiceParameter {
  readonly kind: 'choice';
  readonly spec: ExplorationParameterSpec;
  readonly questionId: string;
  readonly wireOptions: readonly WireOptionEntry[];
  readonly allowSkip: boolean;
  readonly question: Extract<ExplorationDecisionQuestion, { kind: 'choice' }>;
}

export interface CompiledBatchScoredParameter {
  readonly kind: 'batch_scored';
  readonly mode: 'noul_batch' | 'score_batch';
  readonly spec: ExplorationParameterSpec;
  readonly allowSkip: boolean;
  readonly entries: ReadonlyArray<{ readonly questionId: string; readonly wireEntry: WireOptionEntry }>;
  readonly questions: readonly ExplorationDecisionQuestion[];
}

export interface CompiledNoulParameter {
  readonly kind: 'noul';
  readonly spec: ExplorationParameterSpec;
  readonly questionId: string;
  readonly threshold: number;
  readonly defaultValue: boolean;
  readonly question: Extract<ExplorationDecisionQuestion, { kind: 'noul' }>;
}

export interface CompiledComposedParameter {
  readonly kind: 'composed';
  readonly spec: ExplorationParameterSpec;
  readonly build: (selectedArgs: Record<string, unknown>, ctx: ExplorationRuntimeContext) => string;
}

export type CompiledParameter = CompiledChoiceParameter | CompiledBatchScoredParameter | CompiledNoulParameter | CompiledComposedParameter;

export interface ParameterResolutionResult {
  readonly compiled: readonly CompiledParameter[];
  readonly questions: readonly ExplorationDecisionQuestion[];
  readonly shardCallsUsed: number;
  readonly totalShards: number;
}

function truncateDescription(text: string): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return '(empty)';
  return normalized.length <= 900 ? normalized : `${normalized.slice(0, 897)}...`;
}

function dedupeOptions(items: readonly ExplorationOptionItem[]): ExplorationOptionItem[] {
  const seen = new Set<string>();
  const out: ExplorationOptionItem[] = [];
  for (const item of items) {
    const key = item.key ?? JSON.stringify(item.value);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function buildWireChoice(spec: ExplorationParameterSpec, questionId: string, items: readonly ExplorationOptionItem[]): CompiledChoiceParameter {
  const allowSkip = Boolean(spec.allowSkipOption) && !spec.required;
  const bounded = items.slice(0, allowSkip ? MAX_WIRE_CHOICE_OPTIONS - 1 : MAX_WIRE_CHOICE_OPTIONS);
  const wireOptions: WireOptionEntry[] = bounded.map((option, index) => ({ wireId: `o:${index}`, option }));
  const options: ExplorationDecisionOption[] = wireOptions.map((entry) => ({ id: entry.wireId, description: truncateDescription(entry.option.label) }));
  if (allowSkip && spec.allowSkipOption) {
    options.push({ id: SKIP_OPTION_ID, description: truncateDescription(spec.allowSkipOption.description) });
  }
  return {
    kind: 'choice',
    spec,
    questionId,
    wireOptions,
    allowSkip,
    question: { kind: 'choice', id: questionId, prompt: truncateDescription(spec.prompt), options },
  };
}

function buildBatchScoredParam(
  spec: ExplorationParameterSpec,
  questionId: string,
  items: readonly ExplorationOptionItem[],
  mode: 'noul_batch' | 'score_batch',
): CompiledBatchScoredParameter {
  const allowSkip = Boolean(spec.allowSkipOption) && !spec.required;
  const entries = items.slice(0, MAX_BATCH_SCORED_OPTIONS).map((option, index) => ({
    questionId: `${questionId}:o:${index}`,
    wireEntry: { wireId: `o:${index}`, option },
  }));
  const basePrompt = truncateDescription(spec.prompt);
  const questions: ExplorationDecisionQuestion[] = entries.map((entry) => {
    const label = truncateDescription(entry.wireEntry.option.label);
    return mode === 'noul_batch'
      ? {
          kind: 'noul',
          id: entry.questionId,
          prompt: `${basePrompt} Candidate: ${label}`,
          trueDescription: `Select "${label}"`,
          falseDescription: `Skip "${label}"`,
        }
      : { kind: 'score', id: entry.questionId, prompt: `${basePrompt} Rate relevance of candidate: ${label}`, legend: BATCH_SCORE_LEGEND };
  });
  return { kind: 'batch_scored', mode, spec, allowSkip, entries, questions };
}

function extractEntryScore(mode: 'noul_batch' | 'score_batch', ans?: DecisionAnswer): number | null {
  if (!ans) return null;
  if (mode === 'noul_batch' && ans.kind === 'noul') return ans.probabilityTrue;
  if (mode === 'score_batch' && ans.kind === 'score') return Math.max(0, Math.min(1, ans.expected / 4));
  return null;
}

function selectBatchScoredOptions(item: CompiledBatchScoredParameter, answers: Record<string, DecisionAnswer>, maxFanOut: number): SelectedOptionValue[] {
  const scored = item.entries
    .flatMap((row) => {
      const score = extractEntryScore(item.mode, answers[row.questionId]);
      return score !== null ? [{ entry: row.wireEntry, score }] : [];
    })
    .sort((a, b) => b.score - a.score);
  if (scored.length === 0) return [];

  const minScore = item.mode === 'score_batch' ? 0.5 : 0.48;
  const top = scored[0];
  if (item.allowSkip && top.score < minScore) return [];

  const limit = Math.max(1, maxFanOut);
  return scored
    .filter((row, idx) => idx === 0 || (idx < limit && row.score >= minScore && row.score >= top.score - 0.18))
    .slice(0, limit)
    .map((row) => ({ wireId: row.entry.wireId, value: row.entry.option.value, label: row.entry.option.label, probability: row.score, skipped: false }));
}

function fallbackSelection(entry: WireOptionEntry): SelectedOptionValue {
  return { wireId: entry.wireId, value: entry.option.value, label: entry.option.label, probability: 0.1, skipped: false };
}

function resolveBatchMode(spec: ExplorationParameterSpec, count: number, strategy: ExplorationSelectionStrategy): 'noul_batch' | 'score_batch' | null {
  if (count <= 1 || count > MAX_BATCH_SCORED_OPTIONS) return null;
  if (strategy === 'score_batch') return 'score_batch';
  if (strategy === 'hybrid' && spec.beam && spec.beam.maxFanOut > 1) return 'score_batch';
  if (strategy === 'noul_batch') return 'noul_batch';
  return null;
}

function buildNoulParam(
  spec: ExplorationParameterSpec,
  questionId: string,
  source: Extract<ExplorationParameterSpec['source'], { kind: 'boolean_noul' }>,
): CompiledNoulParameter {
  const question: Extract<ExplorationDecisionQuestion, { kind: 'noul' }> = {
    kind: 'noul',
    id: questionId,
    prompt: truncateDescription(spec.prompt),
    trueDescription: source.trueLabel,
    falseDescription: source.falseLabel,
  };
  return { kind: 'noul', spec, questionId, threshold: source.threshold ?? 0.5, defaultValue: source.defaultValue ?? false, question };
}

function withRequiredFallback(selections: SelectedOptionValue[], required: boolean, fallbackEntry?: WireOptionEntry): SelectedOptionValue[] {
  return selections.length > 0 || !required || !fallbackEntry ? selections : [fallbackSelection(fallbackEntry)];
}

function decodeChoiceOrBatchSelections(
  item: CompiledChoiceParameter | CompiledBatchScoredParameter,
  answers: Record<string, DecisionAnswer>,
  ctx: ExplorationRuntimeContext,
): SelectedOptionValue[] {
  if (item.kind === 'batch_scored') {
    const fanOut = item.spec.beam ? Math.min(item.spec.beam.maxFanOut, ctx.beamWidth) : 1;
    return withRequiredFallback(selectBatchScoredOptions(item, answers, fanOut), item.spec.required, item.entries[0]?.wireEntry);
  }
  const ans = answers[item.questionId];
  const selections = item.spec.beam
    ? selectBeamOptions(
        ans,
        item.wireOptions,
        { maxFanOut: Math.min(item.spec.beam.maxFanOut, ctx.beamWidth), minProbability: item.spec.beam.minProbability },
        item.allowSkip,
      )
    : [selectSingleOption(ans, item.wireOptions, item.allowSkip)].filter((x): x is SelectedOptionValue => x !== null);
  return withRequiredFallback(selections, item.spec.required, item.wireOptions[0]);
}

function rawOptionsFromEntityPool(
  source: Extract<ExplorationParameterSpec['source'], { kind: 'entity_pool' }>,
  ctx: ExplorationRuntimeContext,
): ExplorationOptionItem[] {
  const maxOptions = source.maxOptions ?? 800;
  const fromCatalogs = (source.includeCatalogKeys ?? []).flatMap((key) => ctx.catalogs.get(key) ?? []);
  return dedupeOptions([...ctx.entityPool.list(source.entityKinds, maxOptions), ...fromCatalogs]).slice(0, maxOptions);
}

function rawOptionsFromSource(spec: ExplorationParameterSpec, ctx: ExplorationRuntimeContext): ExplorationOptionItem[] {
  const source = spec.source;
  switch (source.kind) {
    case 'static_enum':
      return dedupeOptions(source.options);
    case 'discrete_buckets':
      return dedupeOptions(source.buckets.map((b) => ({ key: `bucket:${b.value}`, label: b.label, value: b.value })));
    case 'catalog': {
      const fromCatalog = ctx.catalogs.get(source.catalogKey) ?? [];
      return dedupeOptions(fromCatalog.length > 0 ? fromCatalog : (source.fallbackOptions ?? []));
    }
    case 'entity_pool':
      return rawOptionsFromEntityPool(source, ctx);
    default:
      return [];
  }
}

@Injectable()
export class ParameterSpaceCompiler {
  resolveRawOptions(spec: ExplorationParameterSpec, ctx: ExplorationRuntimeContext, excludedValues?: ReadonlySet<string>): ExplorationOptionItem[] {
    const items = rawOptionsFromSource(spec, ctx);
    if (!excludedValues || excludedValues.size === 0) return items;
    return items.filter((item) => !excludedValues.has(JSON.stringify(item.value)));
  }

  isToolSatisfiable(tool: ExplorationToolDefinition, ctx: ExplorationRuntimeContext, excludedByParam?: ReadonlyMap<string, ReadonlySet<string>>): boolean {
    if (!tool.readOnly) return false;
    if (tool.isRunnable && !tool.isRunnable(ctx)) return false;
    for (const param of tool.parameters) {
      if (!param.required || param.source.kind === 'boolean_noul' || param.source.kind === 'composed_query') continue;
      if (this.resolveRawOptions(param, ctx, excludedByParam?.get(param.name)).length === 0) return false;
    }
    return true;
  }

  fitsSingleCall(tool: ExplorationToolDefinition, ctx: ExplorationRuntimeContext): boolean {
    for (const param of tool.parameters) {
      if (param.source.kind === 'boolean_noul' || param.source.kind === 'composed_query') continue;
      const limit = param.allowSkipOption && !param.required ? MAX_WIRE_CHOICE_OPTIONS - 1 : MAX_WIRE_CHOICE_OPTIONS;
      if (this.resolveRawOptions(param, ctx).length > limit) return false;
    }
    return true;
  }

  private async compileCandidateParam(input: {
    readonly toolId: string;
    readonly spec: ExplorationParameterSpec;
    readonly questionId: string;
    readonly ctx: ExplorationRuntimeContext;
    readonly state: Record<string, unknown>;
    readonly model: ExplorationDecisionModelDescriptor;
    readonly decisionClient: DecisionClientContract;
    readonly remainingProviderCalls: number;
    readonly excluded?: ReadonlySet<string>;
    readonly strategy: ExplorationSelectionStrategy;
  }): Promise<{ compiled: CompiledParameter | null; questions: ExplorationDecisionQuestion[]; shardCallsUsed: number; totalShards: number }> {
    const rawOptions = this.resolveRawOptions(input.spec, input.ctx, input.excluded);
    if (rawOptions.length === 0) {
      if (input.spec.required) throw new Error(`EXPLORATION_PARAM_EMPTY:${input.toolId}:${input.spec.name}`);
      return { compiled: null, questions: [], shardCallsUsed: 0, totalShards: 0 };
    }

    const singleLimit = Boolean(input.spec.allowSkipOption) && !input.spec.required ? MAX_WIRE_CHOICE_OPTIONS - 1 : MAX_WIRE_CHOICE_OPTIONS;
    let finalists = rawOptions;
    let shardCallsUsed = 0;
    let totalShards = 0;

    if (rawOptions.length > singleLimit) {
      const sharded = await this.narrowWithTournamentShards({
        spec: input.spec,
        rawOptions,
        state: input.state,
        model: input.model,
        decisionClient: input.decisionClient,
        remainingProviderCalls: input.remainingProviderCalls,
        signal: input.ctx.signal,
      });
      finalists = sharded.finalists;
      shardCallsUsed = sharded.callsUsed;
      totalShards = sharded.shardCount;
    }

    const batchMode = resolveBatchMode(input.spec, finalists.length, input.strategy);
    if (batchMode) {
      const batchParam = buildBatchScoredParam(input.spec, input.questionId, finalists, batchMode);
      return { compiled: batchParam, questions: [...batchParam.questions], shardCallsUsed, totalShards };
    }
    const choiceParam = buildWireChoice(input.spec, input.questionId, finalists);
    return { compiled: choiceParam, questions: [choiceParam.question], shardCallsUsed, totalShards };
  }

  async compileParameters(input: {
    readonly tool: ExplorationToolDefinition;
    readonly ctx: ExplorationRuntimeContext;
    readonly state: Record<string, unknown>;
    readonly model: ExplorationDecisionModelDescriptor;
    readonly decisionClient: DecisionClientContract;
    readonly remainingProviderCalls: number;
    readonly prefix?: string;
    readonly excludedByParam?: ReadonlyMap<string, ReadonlySet<string>>;
    readonly selectionStrategy?: ExplorationSelectionStrategy;
  }): Promise<ParameterResolutionResult> {
    const compiled: CompiledParameter[] = [];
    const questions: ExplorationDecisionQuestion[] = [];
    let shardCallsUsed = 0;
    let totalShards = 0;
    const prefix = input.prefix ?? 'param';
    const strategy: ExplorationSelectionStrategy = input.selectionStrategy ?? 'choice';

    for (const spec of input.tool.parameters) {
      const questionId = `${prefix}:${spec.name}`;
      if (spec.source.kind === 'composed_query') {
        compiled.push({ kind: 'composed', spec, build: spec.source.build });
      } else if (spec.source.kind === 'boolean_noul') {
        const noul = buildNoulParam(spec, questionId, spec.source);
        compiled.push(noul);
        questions.push(noul.question);
      } else {
        const res = await this.compileCandidateParam({
          toolId: input.tool.id,
          spec,
          questionId,
          ctx: input.ctx,
          state: input.state,
          model: input.model,
          decisionClient: input.decisionClient,
          remainingProviderCalls: Math.max(0, input.remainingProviderCalls - shardCallsUsed),
          excluded: input.excludedByParam?.get(spec.name),
          strategy,
        });
        if (res.compiled) compiled.push(res.compiled);
        questions.push(...res.questions);
        shardCallsUsed += res.shardCallsUsed;
        totalShards += res.totalShards;
      }
    }
    return { compiled, questions, shardCallsUsed, totalShards };
  }

  materializeArguments(compiled: readonly CompiledParameter[], answers: Record<string, DecisionAnswer>, ctx: ExplorationRuntimeContext): BeamArgAssignment[] {
    const perParamChoices: Array<{ name: string; selections: SelectedOptionValue[] }> = [];
    const fixedBooleans: Record<string, boolean> = {};
    const composedSpecs: CompiledComposedParameter[] = [];

    for (const item of compiled) {
      if (item.kind === 'composed') composedSpecs.push(item);
      else if (item.kind === 'noul') {
        const ans = answers[item.questionId];
        fixedBooleans[item.spec.name] = ans?.kind === 'noul' ? ans.probabilityTrue >= item.threshold : item.defaultValue;
      } else {
        const selections = decodeChoiceOrBatchSelections(item, answers, ctx);
        if (selections.length > 0) perParamChoices.push({ name: item.spec.name, selections });
      }
    }

    const maxTotalFanOut = Math.max(1, Math.min(ctx.beamWidth, ctx.budget.maxParallelTools));
    return expandBeamCombinations(perParamChoices, maxTotalFanOut).map((assignment) => {
      const merged: Record<string, unknown> = { ...fixedBooleans, ...assignment.args };
      for (const composed of composedSpecs) merged[composed.spec.name] = composed.build(merged, ctx);
      return { args: merged, jointProbability: assignment.jointProbability };
    });
  }

  private async narrowWithTournamentShards(input: {
    readonly spec: ExplorationParameterSpec;
    readonly rawOptions: readonly ExplorationOptionItem[];
    readonly state: Record<string, unknown>;
    readonly model: ExplorationDecisionModelDescriptor;
    readonly decisionClient: DecisionClientContract;
    readonly remainingProviderCalls: number;
    readonly signal?: AbortSignal;
  }): Promise<{ finalists: ExplorationOptionItem[]; callsUsed: number; shardCount: number }> {
    const pinned = input.rawOptions.filter((opt) => opt.pinned).slice(0, MAX_PINNED_PER_SHARD);
    const pinnedKeys = new Set(pinned.map((opt) => opt.key ?? JSON.stringify(opt.value)));
    const unpinned = input.rawOptions.filter((opt) => !pinnedKeys.has(opt.key ?? JSON.stringify(opt.value)));
    const chunkSize = Math.max(32, SHARD_PAYLOAD_SIZE - pinned.length);
    const shards: ExplorationOptionItem[][] = [];
    for (let i = 0; i < unpinned.length; i += chunkSize) shards.push([...pinned, ...unpinned.slice(i, i + chunkSize)]);

    const allowedShardCalls = Math.max(0, Math.min(shards.length, input.remainingProviderCalls - 1));
    if (allowedShardCalls === 0) return { finalists: input.rawOptions.slice(0, SHARD_PAYLOAD_SIZE), callsUsed: 0, shardCount: 0 };

    const activeShards = shards.slice(0, allowedShardCalls);
    const promotePerShard = Math.max(4, Math.floor(220 / activeShards.length));
    const promoted: Array<{ option: ExplorationOptionItem; score: number }> = [];
    let callsUsed = 0;

    for (let offset = 0; offset < activeShards.length; offset += SHARD_CONCURRENCY) {
      const batch = activeShards.slice(offset, offset + SHARD_CONCURRENCY);
      const batchResults = await Promise.all(
        batch.map(async (shard, idx) => {
          const compiledShard = buildWireChoice(
            { ...input.spec, required: true, allowSkipOption: undefined },
            `shard:${input.spec.name}:${offset + idx}`,
            shard,
          );
          const result = await input.decisionClient.askMany({
            model: input.model,
            state: input.state,
            questions: [compiledShard.question],
            signal: input.signal,
          });
          callsUsed += 1;
          const top = selectBeamOptions(
            result.answers[compiledShard.questionId],
            compiledShard.wireOptions,
            { maxFanOut: promotePerShard, minProbability: 0 },
            false,
          );
          return top.map((sel) => ({ option: compiledShard.wireOptions.find((e) => e.wireId === sel.wireId)?.option ?? shard[0], score: sel.probability }));
        }),
      );
      for (const items of batchResults) promoted.push(...items);
    }

    promoted.sort((a, b) => b.score - a.score);
    return {
      finalists: dedupeOptions([...pinned, ...promoted.map((item) => item.option)]).slice(0, SHARD_PAYLOAD_SIZE),
      callsUsed,
      shardCount: activeShards.length,
    };
  }
}
