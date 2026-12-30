import { Injectable } from '@nestjs/common';
import {
  DEFAULT_EXPLORATION_BUDGET,
  EXPLORATION_FINDING_CATEGORIES,
  EXPLORATION_FINDING_SEVERITIES,
  type ExplorationBudget,
  ExplorationBudgetSchema,
  type ExplorationDossier,
  type ExplorationEvidenceItem,
  type ExplorationFinding,
  type ExplorationFindingCategory,
  type ExplorationFindingSeverity,
  type ExplorationHints,
  type ExplorationSelectionStrategy,
  type ExplorationStreamEvent,
  type ExplorationTraceEntry,
} from '@/server/shared/types/decision-exploration';
import type { DecisionAnswer } from '@/server/shared/types/decision-graph';
import { DecisionClientContract, type ExplorationDecisionModelDescriptor, type ExplorationDecisionQuestion } from '../contracts/decision-client.contract';
import type {
  ExplorationOptionItem,
  ExplorationPack,
  ExplorationRuntimeContext,
  ExplorationToolDefinition,
  ExplorationToolExecutionOutput,
} from '../contracts/exploration-pack.contract';
import { canonicalizeExplorationArgs } from './canonical-args';
import { DossierBuilderService } from './dossier-builder.service';
import { EntityPool, redactSensitiveValue } from './entity-pool.service';
import { ExplorationStateBuilder } from './exploration-state.builder';
import { ParameterSpaceCompiler } from './parameter-space.compiler';

const FINISH_TOOL_ID = 'finish_exploration' as const;

const RELEVANCE_LEGEND = [
  { id: 'r0', label: '0 - Irrelevant or noise', value: 0 },
  { id: 'r1', label: '1 - Marginally related background', value: 1 },
  { id: 'r2', label: '2 - Useful context or lead', value: 2 },
  { id: 'r3', label: '3 - Strong evidence directly advancing the investigation', value: 3 },
  { id: 'r4', label: '4 - Definitive root-cause or exact answer evidence', value: 4 },
] as const;

export interface RunExplorationEngineInput {
  readonly objective: string;
  readonly focus?: string;
  readonly model: ExplorationDecisionModelDescriptor;
  readonly packs: readonly ExplorationPack[];
  readonly workspaceRoot?: string | null;
  readonly projectId?: string | null;
  readonly permittedMcpNames?: readonly string[];
  readonly hints?: ExplorationHints;
  readonly beamWidth?: number;
  readonly selectionStrategy?: ExplorationSelectionStrategy;
  readonly budget?: Partial<ExplorationBudget>;
  readonly signal?: AbortSignal;
}

type TraceRecorder = (entry: Omit<ExplorationTraceEntry, 'sequence'>) => void;
type CanonicalAssignment = { readonly args: Record<string, unknown>; readonly jointProbability: number; readonly fingerprint: string };

function canonicalJson(value: unknown): string {
  if (value === null || value === undefined || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

function buildPassAQuestions(input: {
  readonly toolCandidates: ReadonlyArray<{ id: string; description: string }>;
  readonly selectionStrategy: ExplorationSelectionStrategy;
  readonly canFinish: boolean;
  readonly hasLastStepEvidence: boolean;
}): { readonly questions: ExplorationDecisionQuestion[]; readonly useBatchToolSelection: boolean } {
  const useBatchToolSelection = (input.selectionStrategy === 'noul_batch' || input.selectionStrategy === 'score_batch') && input.toolCandidates.length <= 24;
  const questions: ExplorationDecisionQuestion[] = useBatchToolSelection
    ? input.toolCandidates.map((cand) =>
        input.selectionStrategy === 'noul_batch'
          ? {
              kind: 'noul' as const,
              id: `q_tool:${cand.id}`,
              prompt: `Should we select this read-only exploration action next? ${cand.description}`,
              trueDescription: `Select ${cand.description}`,
              falseDescription: `Skip ${cand.description}`,
            }
          : {
              kind: 'score' as const,
              id: `q_tool:${cand.id}`,
              prompt: `Rate how useful this read-only exploration action is next: ${cand.description}`,
              legend: RELEVANCE_LEGEND,
            },
      )
    : [
        {
          kind: 'choice',
          id: 'q_tool',
          prompt: 'Select the best read-only exploration tool to advance the investigation next, or finish if evidence is already sufficient.',
          options: [...input.toolCandidates],
        },
      ];

  if (input.canFinish) {
    questions.push({
      kind: 'noul',
      id: 'q_stop',
      prompt: 'Do the collected observations and citations already contain enough concrete evidence to satisfy the exploration objective?',
      trueDescription: 'Sufficient concrete evidence has been gathered.',
      falseDescription: 'More exploration is needed to find concrete evidence.',
    });
  }
  if (input.hasLastStepEvidence) {
    questions.push({
      kind: 'score',
      id: 'q_last_relevance',
      prompt: 'Rate how directly relevant and useful the most recent observation(s) are to answering the exploration objective.',
      legend: RELEVANCE_LEGEND,
    });
  }
  return { questions, useBatchToolSelection };
}

function scoreBatchAnswer(ans?: DecisionAnswer): number {
  if (ans?.kind === 'noul') return ans.probabilityTrue;
  if (ans?.kind === 'score') return Math.max(0, Math.min(1, ans.expected / 4));
  return -1;
}

function decodeToolSelection(
  answers: Record<string, DecisionAnswer>,
  toolCandidates: ReadonlyArray<{ id: string }>,
  useBatchToolSelection: boolean,
): { readonly selectedToolWireId?: string; readonly selectedToolConfidence?: number } {
  if (!useBatchToolSelection) {
    const toolAnswer = answers.q_tool;
    return toolAnswer?.kind === 'choice' ? { selectedToolWireId: toolAnswer.selectedId, selectedToolConfidence: toolAnswer.confidence } : {};
  }
  let best: { id?: string; score: number } = { score: -1 };
  for (const cand of toolCandidates) {
    const score = scoreBatchAnswer(answers[`q_tool:${cand.id}`]);
    if (score > best.score) best = { id: cand.id, score };
  }
  return { selectedToolWireId: best.id, selectedToolConfidence: best.score >= 0 ? best.score : undefined };
}

function applyLastStepRelevance(
  answers: Record<string, DecisionAnswer>,
  evidence: ExplorationEvidenceItem[],
  lastStepEvidenceIds: readonly string[],
): number | undefined {
  const ans = answers.q_last_relevance;
  if (ans?.kind !== 'score' || lastStepEvidenceIds.length === 0) return undefined;
  const score = Math.max(0, Math.min(4, ans.expected));
  for (const item of evidence) {
    if (lastStepEvidenceIds.includes(item.id)) item.relevanceScore = score;
  }
  return score;
}

function canonicalizeFreshAssignments(
  chosenTool: ExplorationToolDefinition,
  concreteAssignments: ReadonlyArray<{ args: Record<string, unknown>; jointProbability: number }>,
  ctx: ExplorationRuntimeContext,
  visitedFingerprints: ReadonlySet<string>,
): CanonicalAssignment[] {
  const orderedParamKeys = chosenTool.parameters.map((param) => param.name);
  const seenInStep = new Set<string>();
  const fresh: CanonicalAssignment[] = [];
  for (const assignment of concreteAssignments) {
    const canonical = chosenTool.canonicalizeArgs
      ? chosenTool.canonicalizeArgs(assignment.args, ctx)
      : canonicalizeExplorationArgs(assignment.args, { orderedKeys: orderedParamKeys });
    const fingerprint = `${chosenTool.id}:${canonical.semanticKey}`;
    if (visitedFingerprints.has(fingerprint) || seenInStep.has(fingerprint)) continue;
    seenInStep.add(fingerprint);
    fresh.push({ args: canonical.args, jointProbability: assignment.jointProbability, fingerprint });
  }
  return fresh;
}

function applyCatalogUpdates(catalogs: Map<string, ExplorationOptionItem[]>, updates?: Record<string, readonly ExplorationOptionItem[]>): void {
  if (!updates) return;
  for (const [key, items] of Object.entries(updates)) {
    const merged = new Map<string, ExplorationOptionItem>();
    for (const item of [...(catalogs.get(key) ?? []), ...items]) merged.set(item.key ?? JSON.stringify(item.value), item);
    catalogs.set(key, [...merged.values()]);
  }
}

function harvestProbeEntities(output: ExplorationToolExecutionOutput, entityPool: EntityPool, steps: number): Record<string, string[]> {
  const harvested: Record<string, string[]> = {};
  const merge = (source?: Partial<Record<string, readonly string[]>>) => {
    if (!source) return;
    for (const [k, vals] of Object.entries(source)) {
      if (vals?.length) harvested[k] = [...new Set([...(harvested[k] ?? []), ...vals])];
    }
  };
  if (output.harvestedEntities) {
    entityPool.addMany(output.harvestedEntities, steps);
    merge(output.harvestedEntities);
  }
  merge(entityPool.harvestFromText(output.excerpt, steps));
  if (output.raw !== undefined) merge(entityPool.harvestFromStructured(output.raw, steps));
  return harvested;
}

function ingestProbeSuccess(input: {
  readonly chosenTool: ExplorationToolDefinition;
  readonly output: ExplorationToolExecutionOutput;
  readonly redactedArgs: Record<string, unknown>;
  readonly jointProbability: number;
  readonly steps: number;
  readonly catalogs: Map<string, ExplorationOptionItem[]>;
  readonly entityPool: EntityPool;
  readonly evidence: ExplorationEvidenceItem[];
  readonly findings: ExplorationFinding[];
}): { readonly evidenceId: string; readonly safeSummary: string } {
  const { output, catalogs, entityPool, evidence, findings, chosenTool, steps } = input;
  applyCatalogUpdates(catalogs, output.catalogUpdates);
  const harvested = harvestProbeEntities(output, entityPool, steps);
  const evidenceId = `ev:${evidence.length + 1}`;
  const safeSummary = String(redactSensitiveValue(output.summary)).slice(0, 2_000);

  evidence.push({
    id: evidenceId,
    pack: chosenTool.pack,
    toolId: chosenTool.id,
    step: steps,
    summary: safeSummary,
    excerpt: String(redactSensitiveValue(output.excerpt)).slice(0, 16_000),
    arguments: input.redactedArgs,
    citations: [...(output.citations ?? [])],
    relevanceScore: 2,
    confidence: Math.min(1, Math.max(0, input.jointProbability)),
    ...(Object.keys(harvested).length > 0 ? { harvestedEntities: harvested } : {}),
  });
  catalogs.set(
    '__evidence__',
    evidence.map((ev) => ({
      key: ev.id,
      value: ev.id,
      label: `${ev.id} [${ev.toolId}] (score ${ev.relevanceScore.toFixed(1)}): ${ev.summary.slice(0, 220)}`,
      pinned: ev.step === steps,
    })),
  );
  if (output.findings?.length) findings.push(...output.findings);
  return { evidenceId, safeSummary };
}

function recordVisitedPrimaryParam(
  visitedPrimaryParamValues: Map<string, Map<string, Set<string>>>,
  tool: ExplorationToolDefinition,
  args: Record<string, unknown>,
): void {
  if (tool.role !== 'inspect' && tool.role !== 'catalog' && tool.role !== 'triage') return;
  const primaryParam = tool.parameters.find(
    (param) => param.required && (param.source.kind === 'entity_pool' || param.source.kind === 'catalog' || param.source.kind === 'static_enum'),
  );
  if (!primaryParam || !(primaryParam.name in args)) return;
  const byParam = visitedPrimaryParamValues.get(tool.id) ?? new Map<string, Set<string>>();
  visitedPrimaryParamValues.set(tool.id, byParam);
  const set = byParam.get(primaryParam.name) ?? new Set<string>();
  byParam.set(primaryParam.name, set);
  set.add(JSON.stringify(args[primaryParam.name]));
}

function collectReadOnlyTools(packs: readonly ExplorationPack[], ctx: ExplorationRuntimeContext): ExplorationToolDefinition[] {
  const allTools: ExplorationToolDefinition[] = [];
  for (const pack of packs) {
    for (const tool of pack.getTools(ctx)) {
      if (tool.readOnly !== true) throw new Error(`EXPLORATION_MUTATING_TOOL_FORBIDDEN:${tool.id}`);
      allTools.push(tool);
    }
  }
  return allTools;
}

function checkBudgetStop(input: {
  readonly signal?: AbortSignal;
  readonly remainingMs: number;
  readonly providerCalls: number;
  readonly toolExecutions: number;
  readonly budget: ExplorationBudget;
}): string | null {
  if (input.signal?.aborted) return 'cancelled';
  if (input.remainingMs <= 0) return 'timeout';
  if (input.providerCalls >= input.budget.maxProviderCalls) return 'provider_call_budget_exceeded';
  if (input.toolExecutions >= input.budget.maxToolExecutions) return 'tool_execution_budget_exceeded';
  return null;
}

async function runWithTimeout<T>(work: Promise<T>, timeoutMs: number, signal?: AbortSignal): Promise<T> {
  if (timeoutMs <= 0) throw new Error('EXPLORATION_TIMEOUT');
  if (signal?.aborted) throw new Error('EXPLORATION_CANCELLED');
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const race = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('EXPLORATION_TIMEOUT')), timeoutMs);
    if (signal) {
      onAbort = () => reject(new Error('EXPLORATION_CANCELLED'));
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
  try {
    return await Promise.race([work, race]);
  } finally {
    if (timer) clearTimeout(timer);
    if (signal && onAbort) signal.removeEventListener('abort', onAbort);
  }
}

function buildTriageQuestions(): ExplorationDecisionQuestion[] {
  return [
    {
      kind: 'choice',
      id: 'triage_category',
      prompt: 'Classify the primary defect or issue category visible in `triageTarget`, or choose `clean` if no defect is supported.',
      options: EXPLORATION_FINDING_CATEGORIES.map((category) => ({ id: category, description: `Category: ${category}` })),
    },
    {
      kind: 'choice',
      id: 'triage_severity',
      prompt: 'Classify the severity of the issue in `triageTarget`.',
      options: EXPLORATION_FINDING_SEVERITIES.map((severity) => ({ id: severity, description: `Severity: ${severity}` })),
    },
    {
      kind: 'noul',
      id: 'triage_actionable',
      prompt: 'Is there concrete, directly verifiable evidence in `triageTarget` supporting an actionable finding?',
      trueDescription: 'Yes, concrete actionable evidence is present.',
      falseDescription: 'No, evidence is inconclusive or clean.',
    },
  ];
}

interface ExplorationLoopState {
  readonly startedAt: number;
  readonly budget: ReturnType<typeof ExplorationBudgetSchema.parse>;
  readonly beamWidth: number;
  readonly selectionStrategy: ExplorationSelectionStrategy;
  readonly entityPool: EntityPool;
  readonly catalogs: Map<string, ExplorationOptionItem[]>;
  readonly trace: ExplorationTraceEntry[];
  readonly evidence: ExplorationEvidenceItem[];
  readonly findings: ExplorationFinding[];
  readonly visitedFingerprints: Set<string>;
  readonly visitedProbes: string[];
  readonly visitedPrimaryParamValues: Map<string, Map<string, Set<string>>>;
  readonly saturatedToolsAtVersion: Map<string, number>;
  readonly ctx: ExplorationRuntimeContext;
  readonly input: RunExplorationEngineInput;
  readonly remainingMs: () => number;
  readonly recordTrace: TraceRecorder;
  steps: number;
  providerCalls: number;
  toolExecutions: number;
  noProgressSteps: number;
  lastStepEvidenceIds: string[];
}

type StepOutcome = { readonly stop: false } | { readonly stop: true; readonly status: ExplorationDossier['status']; readonly stopReason: string };

function createLoopState(input: RunExplorationEngineInput): ExplorationLoopState {
  const startedAt = Date.now();
  const budget = ExplorationBudgetSchema.parse({ ...DEFAULT_EXPLORATION_BUDGET, ...input.budget });
  const beamWidth = Math.max(1, Math.min(input.beamWidth ?? 3, budget.maxParallelTools));
  const entityPool = new EntityPool();
  const catalogs = new Map<string, ExplorationOptionItem[]>();
  const trace: ExplorationTraceEntry[] = [];
  entityPool.ingestHints(input.hints);
  entityPool.harvestFromText(input.objective, 0, true);

  const ctx: ExplorationRuntimeContext = {
    objective: input.objective,
    workspaceRoot: input.workspaceRoot ?? null,
    projectId: input.projectId ?? null,
    permittedMcpNames: input.permittedMcpNames ?? [],
    signal: input.signal,
    entityPool,
    catalogs,
    budget,
    beamWidth,
  };

  return {
    startedAt,
    budget,
    beamWidth,
    selectionStrategy: input.selectionStrategy ?? 'choice',
    entityPool,
    catalogs,
    trace,
    evidence: [],
    findings: [],
    visitedFingerprints: new Set(),
    visitedProbes: [],
    visitedPrimaryParamValues: new Map(),
    saturatedToolsAtVersion: new Map(),
    ctx,
    input,
    remainingMs: () => budget.timeoutMs - (Date.now() - startedAt),
    recordTrace: (entry) => trace.push({ ...entry, sequence: trace.length + 1 }),
    steps: 0,
    providerCalls: 0,
    toolExecutions: 0,
    noProgressSteps: 0,
    lastStepEvidenceIds: [],
  };
}

function recordVisitedAssignments(loop: ExplorationLoopState, chosenTool: ExplorationToolDefinition, assignments: readonly CanonicalAssignment[]): void {
  for (const assignment of assignments) {
    loop.visitedFingerprints.add(assignment.fingerprint);
    recordVisitedPrimaryParam(loop.visitedPrimaryParamValues, chosenTool, assignment.args);
    loop.visitedProbes.push(`${chosenTool.id}(${canonicalJson(assignment.args).slice(0, 120)})`);
  }
}

function parseTriageDecision(answers: Record<string, DecisionAnswer>) {
  const category = (answers.triage_category?.kind === 'choice' ? answers.triage_category.selectedId : 'clean') as ExplorationFindingCategory;
  const severity = (answers.triage_severity?.kind === 'choice' ? answers.triage_severity.selectedId : 'info') as ExplorationFindingSeverity;
  const actionableProb = answers.triage_actionable?.kind === 'noul' ? answers.triage_actionable.probabilityTrue : 0;
  return { category, severity, actionableProb, isActionable: category !== 'clean' && actionableProb >= 0.6 };
}

function buildDossierFromLoop(
  builder: DossierBuilderService,
  loop: ExplorationLoopState,
  status: ExplorationDossier['status'],
  stopReason: string,
): ExplorationDossier {
  loop.recordTrace({ step: loop.steps, kind: 'stop', durationMs: Date.now() - loop.startedAt, outcome: `${status}:${stopReason}` });
  return builder.build({
    status,
    stopReason,
    objective: loop.input.objective,
    model: loop.input.model,
    steps: loop.steps,
    providerCalls: loop.providerCalls,
    toolExecutions: loop.toolExecutions,
    durationMs: Date.now() - loop.startedAt,
    evidence: loop.evidence,
    findings: loop.findings,
    entityPoolStats: loop.entityPool.stats(),
    trace: loop.trace,
  });
}

function buildStepStateInput(loop: ExplorationLoopState) {
  return {
    objective: loop.input.objective,
    focus: loop.input.focus,
    hints: loop.input.hints,
    step: loop.steps,
    budget: loop.budget,
    providerCallsUsed: loop.providerCalls,
    toolExecutionsUsed: loop.toolExecutions,
    modelContextWindow: loop.input.model.contextWindow,
    catalogs: loop.catalogs,
    entityPool: loop.entityPool,
    evidence: loop.evidence,
    findings: loop.findings,
    visitedProbes: loop.visitedProbes,
  };
}

function isToolRunnableNow(tool: ExplorationToolDefinition, loop: ExplorationLoopState, poolVersion: number, compiler: ParameterSpaceCompiler): boolean {
  if ((tool.role === 'triage' || tool.triageEvidence) && loop.evidence.length === 0) return false;
  if (loop.saturatedToolsAtVersion.get(tool.id) === poolVersion) return false;
  return compiler.isToolSatisfiable(tool, loop.ctx, loop.visitedPrimaryParamValues.get(tool.id));
}

function buildProbeDescriptors(loop: ExplorationLoopState, chosenTool: ExplorationToolDefinition, freshAssignments: readonly CanonicalAssignment[]) {
  const allowedCount = Math.min(freshAssignments.length, loop.budget.maxParallelTools, loop.budget.maxToolExecutions - loop.toolExecutions);
  const selected = freshAssignments.slice(0, allowedCount);
  recordVisitedAssignments(loop, chosenTool, selected);
  return selected.map((assignment, idx) => ({
    probeId: `probe:${loop.steps}:${idx + 1}`,
    assignment,
    redactedArgs: redactSensitiveValue(assignment.args) as Record<string, unknown>,
  }));
}

@Injectable()
export class DecisionExplorationEngineService {
  constructor(
    private readonly decisionClient: DecisionClientContract,
    private readonly parameterCompiler: ParameterSpaceCompiler,
    private readonly stateBuilder: ExplorationStateBuilder,
    private readonly dossierBuilder: DossierBuilderService,
  ) {}

  async run(input: RunExplorationEngineInput): Promise<ExplorationDossier> {
    const stream = this.runStream(input);
    let next = await stream.next();
    while (!next.done) next = await stream.next();
    return next.value;
  }

  private async bootstrapPacks(
    packs: readonly ExplorationPack[],
    ctx: ExplorationRuntimeContext,
    remainingMs: () => number,
    recordTrace: TraceRecorder,
  ): Promise<void> {
    const bootStarted = Date.now();
    await Promise.all(
      packs.map(async (pack) => {
        if (!pack.bootstrapCatalogs) return;
        try {
          const boot = await runWithTimeout(pack.bootstrapCatalogs(ctx), Math.min(15_000, remainingMs()), ctx.signal);
          if (boot.catalogs) for (const [key, items] of Object.entries(boot.catalogs)) ctx.catalogs.set(key, [...items]);
          if (boot.entities) ctx.entityPool.addMany(boot.entities, 0);
          recordTrace({ step: 0, kind: 'bootstrap', toolId: pack.id, durationMs: Date.now() - bootStarted, outcome: boot.summary ?? 'catalog_ready' });
        } catch (error) {
          recordTrace({
            step: 0,
            kind: 'bootstrap',
            toolId: pack.id,
            durationMs: Date.now() - bootStarted,
            outcome: `bootstrap_skipped:${error instanceof Error ? error.message : String(error)}`,
          });
        }
      }),
    );
  }

  private async resolveToolAssignments(input: {
    readonly chosenTool: ExplorationToolDefinition;
    readonly ctx: ExplorationRuntimeContext;
    readonly state: Record<string, unknown>;
    readonly model: ExplorationDecisionModelDescriptor;
    readonly selectionStrategy: ExplorationSelectionStrategy;
    readonly step: number;
    readonly remainingMs: () => number;
    readonly remainingProviderCalls: () => number;
    readonly onProviderCalls: (count: number) => void;
    readonly recordTrace: TraceRecorder;
    readonly excludedByParam?: ReadonlyMap<string, ReadonlySet<string>>;
    readonly fused?: {
      readonly toolId: string;
      readonly compiled: Awaited<ReturnType<ParameterSpaceCompiler['compileParameters']>>;
      readonly answers: Record<string, DecisionAnswer>;
    };
  }): Promise<{ readonly exhaustedBudget: boolean; readonly assignments: Array<{ args: Record<string, unknown>; jointProbability: number }> }> {
    if (input.chosenTool.parameters.length === 0) return { exhaustedBudget: false, assignments: [{ args: {}, jointProbability: 1 }] };
    if (input.fused && input.fused.toolId === input.chosenTool.id) {
      return {
        exhaustedBudget: false,
        assignments: this.parameterCompiler.materializeArguments(input.fused.compiled.compiled, input.fused.answers, input.ctx),
      };
    }
    if (input.remainingProviderCalls() <= 0) return { exhaustedBudget: true, assignments: [] };

    const passBStarted = Date.now();
    const compiledParams = await this.parameterCompiler.compileParameters({
      tool: input.chosenTool,
      ctx: input.ctx,
      state: input.state,
      model: input.model,
      decisionClient: this.decisionClient,
      remainingProviderCalls: input.remainingProviderCalls(),
      prefix: 'p',
      excludedByParam: input.excludedByParam,
      selectionStrategy: input.selectionStrategy,
    });
    input.onProviderCalls(compiledParams.shardCallsUsed);
    if (compiledParams.totalShards > 0) {
      input.recordTrace({
        step: input.step,
        kind: 'tournament_shard',
        toolId: input.chosenTool.id,
        shardCount: compiledParams.totalShards,
        durationMs: Date.now() - passBStarted,
        outcome: `sharded_calls:${compiledParams.shardCallsUsed}`,
      });
    }

    let paramAnswers: Record<string, DecisionAnswer> = {};
    if (compiledParams.questions.length > 0) {
      if (input.remainingProviderCalls() <= 0) return { exhaustedBudget: true, assignments: [] };
      const paramRes = await runWithTimeout(
        this.decisionClient.askMany({ model: input.model, state: input.state, questions: compiledParams.questions, signal: input.ctx.signal }),
        input.remainingMs(),
        input.ctx.signal,
      );
      input.onProviderCalls(1);
      paramAnswers = paramRes.answers;
      input.recordTrace({
        step: input.step,
        kind: 'parameter_pass',
        toolId: input.chosenTool.id,
        durationMs: Date.now() - passBStarted,
        outcome: `params:${compiledParams.questions.length}`,
      });
    }
    return { exhaustedBudget: false, assignments: this.parameterCompiler.materializeArguments(compiledParams.compiled, paramAnswers, input.ctx) };
  }

  private executeProbeBatch(
    chosenTool: ExplorationToolDefinition,
    probeDescriptors: ReadonlyArray<{ probeId: string; assignment: CanonicalAssignment; redactedArgs: Record<string, unknown> }>,
    ctx: ExplorationRuntimeContext,
    remainingMs: () => number,
  ) {
    return Promise.all(
      probeDescriptors.map(async (desc) => {
        const probeStarted = Date.now();
        try {
          const output = await runWithTimeout(chosenTool.execute(desc.assignment.args, ctx), remainingMs(), ctx.signal);
          return { desc, ok: true as const, output, durationMs: Date.now() - probeStarted };
        } catch (error) {
          return { desc, ok: false as const, error: error instanceof Error ? error.message : String(error), durationMs: Date.now() - probeStarted };
        }
      }),
    );
  }

  private async compileFusedSingleTool(
    loop: ExplorationLoopState,
    runnableTools: readonly ExplorationToolDefinition[],
    useCompactToolState: boolean,
    state: Record<string, unknown>,
  ) {
    const singleTool = runnableTools.length === 1 ? runnableTools[0] : null;
    if (useCompactToolState || !singleTool || singleTool.triageEvidence || singleTool.parameters.length > 8) return null;
    if (!this.parameterCompiler.fitsSingleCall(singleTool, loop.ctx)) return null;
    const compiled = await this.parameterCompiler.compileParameters({
      tool: singleTool,
      ctx: loop.ctx,
      state,
      model: loop.input.model,
      decisionClient: this.decisionClient,
      remainingProviderCalls: loop.budget.maxProviderCalls - loop.providerCalls,
      prefix: 'p',
      excludedByParam: loop.visitedPrimaryParamValues.get(singleTool.id),
      selectionStrategy: loop.selectionStrategy,
    });
    return { tool: singleTool, compiled };
  }

  private async runPassA(loop: ExplorationLoopState, runnableTools: readonly ExplorationToolDefinition[]) {
    const stateInput = buildStepStateInput(loop);
    const state = this.stateBuilder.build(stateInput);
    const useCompactToolState = Boolean(loop.input.model.contextWindow && loop.input.model.contextWindow <= 8_192);
    const toolSelectionState = useCompactToolState ? this.stateBuilder.build({ ...stateInput, compactForToolSelection: true }) : state;

    const toolOptions = runnableTools.map((tool, index) => ({ id: `t:${index}`, tool, description: `${tool.description} (${tool.id})` }));
    const canFinish = loop.steps >= loop.budget.minStepsBeforeStop && loop.evidence.length > 0;
    const toolCandidates = [
      ...toolOptions.map((item) => ({ id: item.id, description: item.description.slice(0, 900) })),
      ...(canFinish ? [{ id: FINISH_TOOL_ID, description: 'Finish exploration now because collected evidence is sufficient to answer the objective.' }] : []),
    ];
    const { questions, useBatchToolSelection } = buildPassAQuestions({
      toolCandidates,
      selectionStrategy: loop.selectionStrategy,
      canFinish,
      hasLastStepEvidence: loop.lastStepEvidenceIds.length > 0,
    });

    const fused = await this.compileFusedSingleTool(loop, runnableTools, useCompactToolState, state);
    if (fused) questions.push(...fused.compiled.questions);

    const passAStarted = Date.now();
    const passAResult = await runWithTimeout(
      this.decisionClient.askMany({ model: loop.input.model, state: toolSelectionState, questions, signal: loop.input.signal }),
      loop.remainingMs(),
      loop.input.signal,
    );
    loop.providerCalls += 1;

    const relevanceScore = applyLastStepRelevance(passAResult.answers, loop.evidence, loop.lastStepEvidenceIds);
    loop.lastStepEvidenceIds = [];
    const stopProbability = passAResult.answers.q_stop?.kind === 'noul' ? passAResult.answers.q_stop.probabilityTrue : undefined;
    const { selectedToolWireId, selectedToolConfidence } = decodeToolSelection(passAResult.answers, toolCandidates, useBatchToolSelection);

    loop.recordTrace({
      step: loop.steps,
      kind: 'decision_pass',
      selectedOptionId: selectedToolWireId,
      confidence: selectedToolConfidence,
      stopProbability,
      relevanceScore,
      durationMs: Date.now() - passAStarted,
      outcome: selectedToolWireId ?? 'abstain',
    });

    return { state, toolOptions, fused, answers: passAResult.answers, selectedToolWireId, selectedToolConfidence, stopProbability };
  }

  private async *dispatchToolProbes(
    loop: ExplorationLoopState,
    chosenTool: ExplorationToolDefinition,
    freshAssignments: readonly CanonicalAssignment[],
    state: Record<string, unknown>,
  ): AsyncGenerator<ExplorationStreamEvent, void, unknown> {
    if (chosenTool.triageEvidence) {
      const triageFindings = await this.runSystemOneTriage({
        assignments: freshAssignments,
        evidence: loop.evidence,
        state,
        model: loop.input.model,
        step: loop.steps,
        remainingMs: loop.remainingMs,
        signal: loop.input.signal,
        canCallProvider: () => loop.providerCalls < loop.budget.maxProviderCalls,
        onProviderCall: () => {
          loop.providerCalls += 1;
        },
        recordTrace: loop.recordTrace,
      });
      recordVisitedAssignments(loop, chosenTool, freshAssignments);
      loop.findings.push(...triageFindings);
      return;
    }

    const probeDescriptors = buildProbeDescriptors(loop, chosenTool, freshAssignments);
    for (const desc of probeDescriptors) {
      yield { type: 'exploration-probe-start', step: loop.steps, probeId: desc.probeId, toolId: chosenTool.id, arguments: desc.redactedArgs };
    }

    const outcomes = await this.executeProbeBatch(chosenTool, probeDescriptors, loop.ctx, loop.remainingMs);
    loop.toolExecutions += outcomes.length;
    const stepEvidenceIds: string[] = [];

    for (const outcome of outcomes) {
      if (!outcome.ok) {
        loop.recordTrace({
          step: loop.steps,
          kind: 'probe',
          toolId: chosenTool.id,
          durationMs: outcome.durationMs,
          outcome: `error:${outcome.error.slice(0, 200)}`,
        });
        yield {
          type: 'exploration-probe-result',
          step: loop.steps,
          probeId: outcome.desc.probeId,
          toolId: chosenTool.id,
          ok: false,
          summary: outcome.error,
          durationMs: outcome.durationMs,
          error: outcome.error,
        };
        continue;
      }
      const { evidenceId, safeSummary } = ingestProbeSuccess({
        chosenTool,
        output: outcome.output,
        redactedArgs: outcome.desc.redactedArgs,
        jointProbability: outcome.desc.assignment.jointProbability,
        steps: loop.steps,
        catalogs: loop.catalogs,
        entityPool: loop.entityPool,
        evidence: loop.evidence,
        findings: loop.findings,
      });
      stepEvidenceIds.push(evidenceId);
      loop.recordTrace({
        step: loop.steps,
        kind: 'probe',
        toolId: chosenTool.id,
        beamSize: outcomes.length,
        durationMs: outcome.durationMs,
        outcome: `ok:${evidenceId}`,
      });
      yield {
        type: 'exploration-probe-result',
        step: loop.steps,
        probeId: outcome.desc.probeId,
        toolId: chosenTool.id,
        ok: true,
        summary: safeSummary,
        durationMs: outcome.durationMs,
        evidenceId,
      };
    }
    loop.lastStepEvidenceIds = stepEvidenceIds;
  }

  private handleNoProgressStep(loop: ExplorationLoopState, chosenTool: ExplorationToolDefinition, poolVersion: number): StepOutcome {
    loop.noProgressSteps += 1;
    loop.saturatedToolsAtVersion.set(chosenTool.id, poolVersion);
    if (loop.noProgressSteps >= loop.budget.maxNoProgressSteps) {
      return { stop: true, status: loop.evidence.length > 0 ? 'completed' : 'partial', stopReason: 'no_progress_limit_reached' };
    }
    return { stop: false };
  }

  private evaluatePassAStop(selectedToolWireId: string | undefined, stopProbability: number | undefined, threshold: number): StepOutcome | null {
    if (selectedToolWireId === FINISH_TOOL_ID) return { stop: true, status: 'completed', stopReason: 'model_selected_finish' };
    if (stopProbability !== undefined && stopProbability >= threshold) return { stop: true, status: 'completed', stopReason: 'stop_confidence_reached' };
    return null;
  }

  private async *runSingleStep(
    loop: ExplorationLoopState,
    allTools: readonly ExplorationToolDefinition[],
  ): AsyncGenerator<ExplorationStreamEvent, StepOutcome, unknown> {
    const budgetStop = checkBudgetStop({
      signal: loop.input.signal,
      remainingMs: loop.remainingMs(),
      providerCalls: loop.providerCalls,
      toolExecutions: loop.toolExecutions,
      budget: loop.budget,
    });
    if (budgetStop) return { stop: true, status: 'partial', stopReason: budgetStop };

    const poolVersion = loop.entityPool.version;
    const runnableTools = allTools.filter((tool) => isToolRunnableNow(tool, loop, poolVersion, this.parameterCompiler));
    if (runnableTools.length === 0) return { stop: true, status: loop.evidence.length > 0 ? 'completed' : 'partial', stopReason: 'frontier_exhausted' };

    const passA = await this.runPassA(loop, runnableTools);
    const stopOutcome = this.evaluatePassAStop(passA.selectedToolWireId, passA.stopProbability, loop.budget.stopConfidenceThreshold);
    if (stopOutcome) return stopOutcome;

    const chosenTool = (passA.toolOptions.find((item) => item.id === passA.selectedToolWireId) ?? passA.toolOptions[0]).tool;
    const resolved = await this.resolveToolAssignments({
      chosenTool,
      ctx: loop.ctx,
      state: passA.state,
      model: loop.input.model,
      selectionStrategy: loop.selectionStrategy,
      step: loop.steps,
      remainingMs: loop.remainingMs,
      remainingProviderCalls: () => loop.budget.maxProviderCalls - loop.providerCalls,
      onProviderCalls: (c) => {
        loop.providerCalls += c;
      },
      recordTrace: loop.recordTrace,
      excludedByParam: loop.visitedPrimaryParamValues.get(chosenTool.id),
      fused: passA.fused ? { toolId: passA.fused.tool.id, compiled: passA.fused.compiled, answers: passA.answers } : undefined,
    });
    if (resolved.exhaustedBudget) return { stop: true, status: 'partial', stopReason: 'provider_call_budget_exceeded' };

    const freshAssignments = canonicalizeFreshAssignments(chosenTool, resolved.assignments, loop.ctx, loop.visitedFingerprints);
    loop.steps += 1;
    yield {
      type: 'exploration-decision',
      step: loop.steps,
      toolId: chosenTool.id,
      confidence: passA.selectedToolConfidence,
      stopProbability: passA.stopProbability,
      beamSize: freshAssignments.length,
    };

    if (freshAssignments.length === 0) return this.handleNoProgressStep(loop, chosenTool, poolVersion);
    loop.noProgressSteps = 0;
    yield* this.dispatchToolProbes(loop, chosenTool, freshAssignments, passA.state);
    return { stop: false };
  }

  async *runStream(input: RunExplorationEngineInput): AsyncGenerator<ExplorationStreamEvent, ExplorationDossier, unknown> {
    const loop = createLoopState(input);
    const availablePacks = input.packs.filter((pack) => pack.isAvailable(loop.ctx));
    yield {
      type: 'exploration-started',
      objective: input.objective,
      model: { id: input.model.id, name: input.model.name, provider: input.model.providerName },
      packs: availablePacks.map((p) => p.id),
    };

    const complete = (status: ExplorationDossier['status'], stopReason: string): ExplorationDossier =>
      buildDossierFromLoop(this.dossierBuilder, loop, status, stopReason);
    if (availablePacks.length === 0) {
      const dossier = complete('partial', 'no_available_packs');
      yield { type: 'exploration-completed', dossier };
      return dossier;
    }

    try {
      await this.bootstrapPacks(availablePacks, loop.ctx, loop.remainingMs, loop.recordTrace);
      yield { type: 'exploration-catalog-ready', catalogKeys: [...loop.catalogs.keys()], entityCounts: loop.entityPool.stats() };

      const allTools = collectReadOnlyTools(availablePacks, loop.ctx);
      if (allTools.length === 0) {
        const dossier = complete('partial', 'no_readonly_tools');
        yield { type: 'exploration-completed', dossier };
        return dossier;
      }

      let stopStatus: ExplorationDossier['status'] = 'partial';
      let stopReason = 'step_budget_exceeded';
      while (loop.steps < loop.budget.maxSteps) {
        const outcome = yield* this.runSingleStep(loop, allTools);
        if (outcome.stop) {
          stopStatus = outcome.status;
          stopReason = outcome.stopReason;
          break;
        }
      }

      const dossier = complete(stopStatus, stopReason);
      yield { type: 'exploration-completed', dossier };
      return dossier;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const status: ExplorationDossier['status'] = message === 'EXPLORATION_CANCELLED' || message === 'EXPLORATION_TIMEOUT' ? 'partial' : 'failed';
      const dossier = complete(status, message);
      yield { type: 'exploration-completed', dossier };
      return dossier;
    }
  }

  private async triageEvidenceItem(
    item: ExplorationEvidenceItem,
    input: {
      readonly state: Record<string, unknown>;
      readonly model: ExplorationDecisionModelDescriptor;
      readonly step: number;
      readonly remainingMs: () => number;
      readonly signal?: AbortSignal;
      readonly onProviderCall: () => void;
      readonly recordTrace: TraceRecorder;
    },
    findingIndex: number,
  ): Promise<ExplorationFinding | null> {
    const triageStarted = Date.now();
    const triageState = {
      ...input.state,
      triageTarget: { evidenceId: item.id, toolId: item.toolId, summary: item.summary, excerpt: item.excerpt.slice(0, 6_000), citations: item.citations },
    };
    const result = await runWithTimeout(
      this.decisionClient.askMany({ model: input.model, state: triageState, questions: buildTriageQuestions(), signal: input.signal }),
      input.remainingMs(),
      input.signal,
    );
    input.onProviderCall();

    const { category, severity, actionableProb, isActionable } = parseTriageDecision(result.answers);
    input.recordTrace({
      step: input.step,
      kind: 'triage',
      toolId: 'review_triage_evidence',
      selectedOptionId: `${category}:${severity}`,
      confidence: actionableProb,
      durationMs: Date.now() - triageStarted,
      outcome: isActionable ? `finding:${category}:${severity}` : 'clean',
    });

    if (!isActionable) return null;
    return {
      id: `finding:${input.step}:${findingIndex}`,
      category,
      severity,
      title: `${category} detected in ${item.citations[0]?.ref ?? item.toolId}`,
      summary: item.summary,
      confidence: Number(actionableProb.toFixed(3)),
      citations: item.citations,
      evidenceIds: [item.id],
    };
  }

  private async runSystemOneTriage(input: {
    readonly assignments: ReadonlyArray<{ args: Record<string, unknown>; jointProbability: number }>;
    readonly evidence: readonly ExplorationEvidenceItem[];
    readonly state: Record<string, unknown>;
    readonly model: ExplorationDecisionModelDescriptor;
    readonly step: number;
    readonly remainingMs: () => number;
    readonly signal?: AbortSignal;
    readonly canCallProvider: () => boolean;
    readonly onProviderCall: () => void;
    readonly recordTrace: TraceRecorder;
  }): Promise<ExplorationFinding[]> {
    const out: ExplorationFinding[] = [];
    for (const assignment of input.assignments) {
      if (!input.canCallProvider()) break;
      const targetId = String(assignment.args.evidenceId ?? assignment.args.target ?? '');
      const item = input.evidence.find((candidate) => candidate.id === targetId || candidate.citations.some((c) => c.ref === targetId));
      if (!item) continue;
      const finding = await this.triageEvidenceItem(item, input, out.length + 1);
      if (finding) out.push(finding);
    }
    return out;
  }
}
