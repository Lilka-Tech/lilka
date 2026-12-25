export type ComparisonGroup = 'controlled_same_model' | 'end_to_end_product';

export type ModelTier = 'cheap' | 'workhorse' | 'frontier' | 'unknown';

export interface ModelPricing {
  provider: string;
  inputPer1m: number;
  cacheReadPer1m: number;
  cacheWritePer1m: number;
  outputPer1m: number;
  tier?: ModelTier;
}

export interface BudgetConfig {
  maxUsdPerTask: number;
  maxUsdTotal: number;
  repeatsK: number;
  pilotTasks: number;
  defaultTimeoutSec: number;
}

export interface HarnessConfig {
  id: string;
  comparisonGroup: ComparisonGroup;
  adapter: string;
  mode?: string;
  selfAuthoring: boolean;
  persistencePaths: string[];
  description?: string;
}

export interface BenchmarkConfig {
  version: number;
  models: Record<string, ModelPricing>;
  budget: BudgetConfig;
  harnesses: Record<string, HarnessConfig>;
}

export interface TokenUsageInput {
  inputTokens: number;
  cachedInputTokens: number;
  cacheWriteTokens?: number;
  outputTokens: number;
  reasoningTokens?: number;
}

export interface SelfAuthoringArtifactRef {
  kind: string;
  path: string;
  name?: string;
}

export interface ReworkTransition {
  from?: string;
  to: string;
  passed?: boolean;
}

export interface NormalizedRunRecord {
  harness: string;
  layer: 'layer1_harbor' | 'layer2_stateful' | 'layer3_invariants' | string;
  dataset?: string;
  taskId: string;
  taskIndex?: number;
  repeatIndex?: number;
  provider: string;
  model: string;
  passed: boolean;
  taskLocalPassed?: boolean;
  agentClaimedSuccess: boolean;
  falsePositiveCompletion: boolean;
  invariantsTotal: number;
  invariantsFailed: number;
  inputTokens: number;
  cachedInputTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  firstTurnInputTokens: number;
  durationMs: number;
  modelCallCount: number;
  toolCallCount: number;
  toolErrorCount: number;
  hookMutationCount: number;
  artifactsCreated: number;
  artifactsModified: number;
  artifactsInvoked: number;
  createdArtifacts?: SelfAuthoringArtifactRef[];
  invokedArtifacts?: string[];
  triggeredHooks?: string[];
  costUsdOverride?: number;
  toolErrorRate?: number;
  llmWaitMs?: number;
  toolExecMs?: number;
  bootMs?: number;
  retryCount?: number;
  reworkCount?: number;
  reworkConvertedCount?: number;
  reworkTransitions?: ReworkTransition[];
  errorCategories?: Record<string, number>;
}

export interface CrossTaskReuseSummary {
  eligibleArtifactsCreated: number;
  reusedAcrossTasks: number;
  crossTaskReuseRate: number | null;
  disposableArtifacts: string[];
  reusedArtifacts: string[];
}

export interface HarnessDiagnosticsSummary {
  toolCallsTotal: number;
  toolErrorsTotal: number;
  toolErrorRate: number;
  passedRuns: number;
  tokensPerPass: number | null;
  usdPerPass: number | null;
  medianBootMs: number | null;
  medianLlmWaitMs: number | null;
  medianToolExecMs: number | null;
  retriesTotal: number;
  reworkLoopsTotal: number;
  reworkCyclesEvaluated: number;
  reworkConvertedCount: number;
  reworkEfficacyRate: number | null;
  crossTaskEligibleArtifacts: number;
  crossTaskReusedArtifacts: number;
  crossTaskReuseRate: number | null;
  disposableArtifacts: string[];
  errorCategories: Record<string, number>;
}

export interface HarnessMetricsSummary {
  harness: string;
  comparisonGroup: ComparisonGroup;
  runs: number;
  tasksEvaluated: number;
  passAt1: number;
  passPowK: number;
  taskLocalPassRate: number | null;
  repeatsK: number;
  invariantViolationRate: number;
  falsePositiveCompletionRate: number;
  totalCostUsd: number;
  meanCostUsd: number;
  medianCostUsd: number;
  totalInputTokens: number;
  totalCachedInputTokens: number;
  cacheHitRate: number;
  totalOutputTokens: number;
  meanFirstTurnInputTokens: number;
  medianFirstTurnInputTokens: number;
  meanDurationMs: number;
  medianDurationMs: number;
  artifactsCreatedTotal: number;
  artifactsModifiedTotal: number;
  artifactsInvokedTotal: number;
  artifactUtilizationPct: number;
  crossTaskReuseRate: number | null;
  diagnostics: HarnessDiagnosticsSummary;
}

export interface SelfAuthoringRoiSummary {
  available: boolean;
  referenceKind?: 'peer' | 'legacy_base' | 'none';
  baseHarness: string;
  metaHarness: string;
  artifactsCreated: number;
  artifactsModified: number;
  artifactsInvoked: number;
  utilizationPct: number;
  crossTaskReuseRate: number | null;
  reworkEfficacyRate: number | null;
  disposableArtifacts: string[];
  basePassAt1: number;
  metaPassAt1: number;
  deltaPassAt1: number;
  basePassPowK: number;
  metaPassPowK: number;
  deltaPassPowK: number;
  baseMeanCostUsd: number;
  metaMeanCostUsd: number;
  deltaCostUsd: number;
  costPerAdditionalPassUsd: number | null;
}

export interface AmortizationPoint {
  taskIndex: number;
  runs: number;
  passRate: number;
  taskLocalPassRate: number | null;
  meanCostUsd: number;
  meanDurationMs: number;
  meanFirstTurnInputTokens: number;
  artifactsCreated: number;
  artifactsInvoked: number;
}

export interface HarnessAmortizationCurve {
  harness: string;
  points: AmortizationPoint[];
  firstTaskPassRate: number;
  lastTaskPassRate: number;
  deltaPassRate: number;
  firstTaskMeanCostUsd: number;
  lastTaskMeanCostUsd: number;
  deltaCostUsd: number;
}

export interface ModelHarnessMetricsSummary {
  model: string;
  modelTier: ModelTier;
  harness: string;
  comparisonGroup: ComparisonGroup;
  isLilka: boolean;
  runs: number;
  tasksEvaluated: number;
  passAt1: number;
  passPowK: number;
  taskLocalPassRate: number | null;
  invariantViolationRate: number;
  meanCostUsd: number;
  totalCostUsd: number;
  usdPerPass: number | null;
  medianDurationMs: number;
  toolErrorRate: number;
  reworkEfficacyRate: number | null;
  crossTaskReuseRate: number | null;
  paretoOptimalByMeanCost: boolean;
  paretoOptimalByUsdPerPass: boolean;
}

export interface ParetoThesisComparison {
  smallModel: string;
  smallModelTier: ModelTier;
  lilkaHarness: string;
  lilkaPassAt1: number;
  lilkaMeanCostUsd: number;
  lilkaUsdPerPass: number | null;
  peerReferenceKind?: 'peer' | 'legacy_base';
  baseHarness: string;
  basePassAt1: number;
  baseMeanCostUsd: number;
  baseUsdPerPass: number | null;
  harnessUpliftDelta: number;
  frontierModel: string | null;
  frontierModelTier: ModelTier | null;
  frontierHarness: string | null;
  frontierPassAt1: number | null;
  frontierMeanCostUsd: number | null;
  frontierUsdPerPass: number | null;
  frontierGapClosure: number | null;
  frontierParity: number | null;
  costEfficiencyRatio: number | null;
  meanCostSavingsRatio: number | null;
}

export interface ParetoFrontierSummary {
  points: ModelHarnessMetricsSummary[];
  paretoFrontierByMeanCost: ModelHarnessMetricsSummary[];
  paretoFrontierByUsdPerPass: ModelHarnessMetricsSummary[];
  comparisons: ParetoThesisComparison[];
}

export interface AnalysisOptions {
  repeatsK?: number;
  tierOverrides?: Record<string, ModelTier>;
}

export interface AnalysisSummary {
  schemaVersion: 1;
  generatedAt: string;
  repeatsK: number;
  totalRuns: number;
  budget: {
    maxUsdPerTask: number;
    maxUsdTotal: number;
    observedTotalUsd: number;
    observedMaxRunUsd: number;
    withinTotalBudget: boolean;
    withinPerTaskBudget: boolean;
  };
  controlledSameModel: HarnessMetricsSummary[];
  endToEndProduct: HarnessMetricsSummary[];
  selfAuthoringRoi: SelfAuthoringRoiSummary;
  amortizationCurves: HarnessAmortizationCurve[];
  pareto: ParetoFrontierSummary;
}

export interface HistoryRunRow {
  runId: string;
  timestamp: string;
  harness: string;
  models: string[];
  runs: number;
  passAt1: number;
  taskLocalPassRate: number | null;
  invariantViolationRate: number;
  toolErrorRate: number;
  retriesTotal: number;
  reworkLoopsTotal: number;
  reworkEfficacyRate: number | null;
  crossTaskReuseRate: number | null;
  meanCostUsd: number;
  usdPerPass: number | null;
  medianDurationMs: number;
}

export interface HistoryRunSnapshot {
  runId: string;
  runDir: string;
  sourceFile: string;
  timestamp: string;
  totalRuns: number;
  harnesses: string[];
  models: string[];
  summary: AnalysisSummary;
  rows: HistoryRunRow[];
}

export interface HistoryHarnessDelta {
  harness: string;
  firstRunId: string;
  latestRunId: string;
  appearances: number;
  firstPassAt1: number;
  latestPassAt1: number;
  deltaPassAt1: number;
  firstTaskLocalPassRate: number | null;
  latestTaskLocalPassRate: number | null;
  deltaTaskLocalPassRate: number | null;
  firstInvariantViolationRate: number;
  latestInvariantViolationRate: number;
  deltaInvariantViolationRate: number;
  firstToolErrorRate: number;
  latestToolErrorRate: number;
  deltaToolErrorRate: number;
  firstRetriesTotal: number;
  latestRetriesTotal: number;
  deltaRetriesTotal: number;
  firstMeanCostUsd: number;
  latestMeanCostUsd: number;
  deltaMeanCostUsd: number;
  firstMedianDurationMs: number;
  latestMedianDurationMs: number;
  deltaMedianDurationMs: number;
}

export interface HistorySummary {
  schemaVersion: 1;
  generatedAt: string;
  reportsDir: string;
  snapshots: HistoryRunSnapshot[];
  rows: HistoryRunRow[];
  harnessDeltas: HistoryHarnessDelta[];
  latestSummary: AnalysisSummary | null;
  aggregatedPareto: ParetoFrontierSummary;
}
