import type { ModelPricing, NormalizedRunRecord } from '../analyze';

export type ModelTier = 'weak' | 'workhorse' | 'frontier';

export const MODEL_TIERS: readonly ModelTier[] = ['weak', 'workhorse', 'frontier'] as const;

export type KnownParetoSuiteTarget =
  | 'hard-stateful'
  | 'hard-stateful-v2'
  | 'harbor:terminal-bench-2.0-hard'
  | 'harbor:swe-bench-pro-hard'
  | 'harbor:featurebench-subset';

export type ParetoSuiteTarget = KnownParetoSuiteTarget | (string & {});

export type SuiteRunnerKind = 'stateful' | 'harbor';

export interface SuiteDescriptor {
  id: string;
  runner: SuiteRunnerKind;
  layer: 'layer1_harbor' | 'layer2_stateful';
  suitePath?: string;
  harborSuite?: string;
  defaultTasks: number;
  supportsLayer2Compounding: boolean;
  avgInputTokensPerTask: number;
  avgCacheHitRate: number;
  avgOutputTokensPerTask: number;
  worstInputTokensPerTask: number;
  worstCacheHitRate: number;
  worstOutputTokensPerTask: number;
}

export const PARETO_SUITE_CATALOG: Readonly<Record<KnownParetoSuiteTarget, SuiteDescriptor>> = {
  'hard-stateful': {
    id: 'hard-stateful',
    runner: 'stateful',
    layer: 'layer2_stateful',
    suitePath: 'test/benchmarks/suites/hard-stateful/suite.ts',
    defaultTasks: 6,
    supportsLayer2Compounding: true,
    avgInputTokensPerTask: 320_000,
    avgCacheHitRate: 0.6,
    avgOutputTokensPerTask: 22_000,
    worstInputTokensPerTask: 850_000,
    worstCacheHitRate: 0.2,
    worstOutputTokensPerTask: 48_000,
  },
  'hard-stateful-v2': {
    id: 'hard-stateful-v2',
    runner: 'stateful',
    layer: 'layer2_stateful',
    suitePath: 'test/benchmarks/suites/hard-stateful-v2/suite.ts',
    defaultTasks: 10,
    supportsLayer2Compounding: true,
    avgInputTokensPerTask: 400_000,
    avgCacheHitRate: 0.6,
    avgOutputTokensPerTask: 28_000,
    worstInputTokensPerTask: 1_000_000,
    worstCacheHitRate: 0.2,
    worstOutputTokensPerTask: 60_000,
  },
  'harbor:terminal-bench-2.0-hard': {
    id: 'harbor:terminal-bench-2.0-hard',
    runner: 'harbor',
    layer: 'layer1_harbor',
    harborSuite: 'terminal-bench-2.0-hard',
    defaultTasks: 15,
    supportsLayer2Compounding: false,
    avgInputTokensPerTask: 450_000,
    avgCacheHitRate: 0.55,
    avgOutputTokensPerTask: 25_000,
    worstInputTokensPerTask: 1_100_000,
    worstCacheHitRate: 0.15,
    worstOutputTokensPerTask: 55_000,
  },
  'harbor:swe-bench-pro-hard': {
    id: 'harbor:swe-bench-pro-hard',
    runner: 'harbor',
    layer: 'layer1_harbor',
    harborSuite: 'swe-bench-pro-hard',
    defaultTasks: 15,
    supportsLayer2Compounding: false,
    avgInputTokensPerTask: 550_000,
    avgCacheHitRate: 0.55,
    avgOutputTokensPerTask: 30_000,
    worstInputTokensPerTask: 1_300_000,
    worstCacheHitRate: 0.15,
    worstOutputTokensPerTask: 65_000,
  },
  'harbor:featurebench-subset': {
    id: 'harbor:featurebench-subset',
    runner: 'harbor',
    layer: 'layer1_harbor',
    harborSuite: 'featurebench-subset',
    defaultTasks: 12,
    supportsLayer2Compounding: false,
    avgInputTokensPerTask: 500_000,
    avgCacheHitRate: 0.55,
    avgOutputTokensPerTask: 32_000,
    worstInputTokensPerTask: 1_200_000,
    worstCacheHitRate: 0.15,
    worstOutputTokensPerTask: 68_000,
  },
};

export const DEFAULT_TIER_CANDIDATES: Readonly<Record<ModelTier, readonly string[]>> = {
  weak: ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite-preview', 'gemini-2.5-flash-lite', 'gemini-2.5-flash-lite-preview-09-2025', 'gemini-2.0-flash-lite'],
  workhorse: ['gemini-3-flash-preview', 'gemini-2.5-flash', 'gemini-2.0-flash'],
  frontier: ['gemini-3.1-pro-preview', 'gemini-3-pro-preview', 'gemini-2.5-pro'],
};

export const FALLBACK_MODEL_PRICING: Readonly<Record<string, ModelPricing>> = {
  'gemini-3.5-flash-lite': {
    provider: 'google',
    inputPer1m: 0.1,
    cacheReadPer1m: 0.01,
    cacheWritePer1m: 0.1,
    outputPer1m: 0.4,
  },
  'gemini-3.1-flash-lite-preview': {
    provider: 'google',
    inputPer1m: 0.25,
    cacheReadPer1m: 0.025,
    cacheWritePer1m: 0.25,
    outputPer1m: 1.5,
  },
  'gemini-2.5-flash-lite': {
    provider: 'google',
    inputPer1m: 0.1,
    cacheReadPer1m: 0.01,
    cacheWritePer1m: 0.1,
    outputPer1m: 0.4,
  },
  'gemini-2.5-flash-lite-preview-09-2025': {
    provider: 'google',
    inputPer1m: 0.1,
    cacheReadPer1m: 0.01,
    cacheWritePer1m: 0.1,
    outputPer1m: 0.4,
  },
  'gemini-2.0-flash-lite': {
    provider: 'google',
    inputPer1m: 0.075,
    cacheReadPer1m: 0.01875,
    cacheWritePer1m: 0.075,
    outputPer1m: 0.3,
  },
  'gemini-3-flash-preview': {
    provider: 'google',
    inputPer1m: 0.5,
    cacheReadPer1m: 0.05,
    cacheWritePer1m: 0.5,
    outputPer1m: 3.0,
  },
  'gemini-2.5-flash': {
    provider: 'google',
    inputPer1m: 0.3,
    cacheReadPer1m: 0.03,
    cacheWritePer1m: 0.3,
    outputPer1m: 2.5,
  },
  'gemini-2.0-flash': {
    provider: 'google',
    inputPer1m: 0.1,
    cacheReadPer1m: 0.025,
    cacheWritePer1m: 0.1,
    outputPer1m: 0.4,
  },
  'gemini-3.1-pro-preview': {
    provider: 'google',
    inputPer1m: 2.0,
    cacheReadPer1m: 0.2,
    cacheWritePer1m: 2.0,
    outputPer1m: 12.0,
  },
  'gemini-3-pro-preview': {
    provider: 'google',
    inputPer1m: 2.0,
    cacheReadPer1m: 0.2,
    cacheWritePer1m: 2.0,
    outputPer1m: 12.0,
  },
  'gemini-2.5-pro': {
    provider: 'google',
    inputPer1m: 1.25,
    cacheReadPer1m: 0.125,
    cacheWritePer1m: 1.25,
    outputPer1m: 10.0,
  },
};

export const TIER_FALLBACK_PRICING: Readonly<Record<ModelTier, ModelPricing>> = {
  weak: FALLBACK_MODEL_PRICING['gemini-2.5-flash-lite'],
  workhorse: FALLBACK_MODEL_PRICING['gemini-3-flash-preview'],
  frontier: FALLBACK_MODEL_PRICING['gemini-3.1-pro-preview'],
};

export const DEFAULT_PARETO_HARNESSES: readonly string[] = ['lilka-meta', 'claude-code', 'goose', 'opencode', 'codex', 'gemini-cli'] as const;

export interface ParetoBudgetGuard {
  maxUsdTotal: number;
  maxUsdPerCell: number;
  maxUsdPerTask?: number;
}

export interface ParetoExperimentConfig {
  suite: ParetoSuiteTarget;
  tiers: ModelTier[];
  modelOverrides: Partial<Record<ModelTier, string>>;
  harnesses: string[];
  repeats: number;
  budget: ParetoBudgetGuard;
  maxTasks?: number;
  timeoutMs: number;
  configPath: string;
  outDir: string;
  dryRun: boolean;
  preflightOnly: boolean;
  resume: boolean;
  forceRerun: boolean;
  skipLiveProbe: boolean;
}

export interface ParetoSelfAuthoringDetail {
  created: string[];
  modified: string[];
  invokedCreatedTools: string[];
  triggeredCreatedHooks: string[];
}

export interface ParetoNormalizedRunRecord extends NormalizedRunRecord {
  tier: ModelTier;
  cellId: string;
  localPassed?: boolean;
  crossTaskReuseRate?: number;
  reworkConvertedToPass?: boolean;
  selfAuthoring?: ParetoSelfAuthoringDetail;
}

export type ParetoCellStatus = 'pending' | 'running' | 'completed' | 'failed' | 'skipped_budget';

export interface ParetoCellPlan {
  cellId: string;
  safeId: string;
  tier: ModelTier;
  model: string;
  harness: string;
  repeat: number;
  estimatedCostUsd: number;
  worstCaseCostUsd: number;
}

export interface ParetoCellState extends ParetoCellPlan {
  status: ParetoCellStatus;
  actualCostUsd: number;
  fromBaselineCache?: boolean;
  startedAt?: string;
  finishedAt?: string;
  recordsPath?: string;
  rawReportPath?: string;
  runCount: number;
  passedCount: number;
  error?: string | null;
}

export interface ParetoCheckpoint {
  schemaVersion: 1;
  createdAt: string;
  updatedAt: string;
  suite: string;
  tiers: Partial<Record<ModelTier, string>>;
  harnesses: string[];
  repeats: number;
  budget: ParetoBudgetGuard;
  spentUsd: number;
  haltedByBudget: boolean;
  haltReason?: string | null;
  cells: ParetoCellState[];
}

export interface ParetoCombinedOutput {
  schemaVersion: 1;
  generatedAt: string;
  suite: string;
  tiers: Partial<Record<ModelTier, string>>;
  harnesses: string[];
  repeats: number;
  budget: {
    maxUsdTotal: number;
    maxUsdPerCell: number;
    spentUsd: number;
    haltedByBudget: boolean;
  };
  runs: ParetoNormalizedRunRecord[];
}

export function isModelTier(value: string): value is ModelTier {
  return value === 'weak' || value === 'workhorse' || value === 'frontier';
}

export function buildCellId(tier: ModelTier, model: string, harness: string, repeat: number): string {
  return `${tier}::${model}::${harness}::r${repeat}`;
}

export function sanitizeCellId(cellId: string): string {
  return cellId.replace(/[^a-zA-Z0-9._-]+/g, '_');
}

export function resolveSuiteDescriptor(suite: ParetoSuiteTarget): SuiteDescriptor {
  if (Object.hasOwn(PARETO_SUITE_CATALOG, suite)) {
    return PARETO_SUITE_CATALOG[suite as KnownParetoSuiteTarget];
  }
  if (suite.startsWith('harbor:')) {
    const harborSuite = suite.slice('harbor:'.length);
    return {
      id: suite,
      runner: 'harbor',
      layer: 'layer1_harbor',
      harborSuite,
      defaultTasks: 15,
      supportsLayer2Compounding: false,
      avgInputTokensPerTask: 500_000,
      avgCacheHitRate: 0.55,
      avgOutputTokensPerTask: 28_000,
      worstInputTokensPerTask: 1_200_000,
      worstCacheHitRate: 0.15,
      worstOutputTokensPerTask: 60_000,
    };
  }
  return {
    id: suite,
    runner: 'stateful',
    layer: 'layer2_stateful',
    suitePath: suite,
    defaultTasks: 6,
    supportsLayer2Compounding: true,
    avgInputTokensPerTask: 350_000,
    avgCacheHitRate: 0.6,
    avgOutputTokensPerTask: 24_000,
    worstInputTokensPerTask: 900_000,
    worstCacheHitRate: 0.2,
    worstOutputTokensPerTask: 50_000,
  };
}
