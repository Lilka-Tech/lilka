import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { DEFAULT_BASELINES_ROOT, formatCacheHitLog, isCacheableHarness, loadBaselineRuns, saveBaselineRuns } from '../adapters/baseline-cache';
import {
  buildHarborRunPlan,
  type HarborSuiteManifest,
  type HarborSuiteRunPlan,
  loadHarborManifest,
  loadModelRatesFromConfig,
  type NormalizedHarborRunRecord,
  normalizeHarborJobDirectory,
  splitProviderAndModel,
} from './harbor-suite-helpers';

export interface HarborSuiteCliOptions {
  manifest: string;
  harnesses: string[];
  model: string;
  repeatsK?: number;
  maxTasks?: number;
  concurrency: number;
  timeoutMultiplier: number;
  explicitTimeoutMultiplier?: boolean;
  timeoutMs?: number;
  maxUsdPerTask?: number;
  maxUsdTotal?: number;
  jobsDir: string;
  outPath: string;
  dryRun: boolean;
  useBaselines: boolean;
  forceRerun: boolean;
  baselinesDir: string;
  lilkaTarballPath?: string;
  envFilePath?: string;
}

export interface HarborPreflightStatus {
  harborAvailable: boolean;
  harborVersion: string | null;
  dockerAvailable: boolean;
  dockerMessage: string;
  dockerHost?: string;
}

export interface DockerProbeOutcome {
  ok: boolean;
  version: string;
  error: string;
}

export interface ResolvedDockerHostStatus {
  dockerAvailable: boolean;
  dockerMessage: string;
  dockerHost?: string;
}

export interface HarborHarnessExecutionStatus {
  harness: string;
  status: 'planned' | 'completed' | 'failed' | 'skipped_budget' | 'cached';
  exitCode: number | null;
  trialsCollected: number;
  observedCostUsd: number;
  command: string[];
  error?: string;
}

export interface HarborSuiteRunReport {
  schemaVersion: 1;
  runner: 'harbor';
  layer: 'layer1_harbor';
  manifestId: string;
  dataset: string;
  provider: string;
  model: string;
  generatedAt: string;
  dryRun: boolean;
  preflight: HarborPreflightStatus;
  budget: {
    maxUsdPerTask: number;
    maxUsdTotal: number;
    estimatedMaxTotalUsd: number;
    observedTotalUsd: number;
    budgetExceeded: boolean;
  };
  plans: HarborSuiteRunPlan[];
  executions: HarborHarnessExecutionStatus[];
  runs: NormalizedHarborRunRecord[];
}

export const DEFAULT_HARBOR_HARNESSES = ['lilka-meta', 'claude-code', 'codex', 'opencode', 'gemini-cli', 'aider', 'goose', 'openhands', 'cline'];

function parseCliFlags(argv: readonly string[]): Record<string, string | boolean> {
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) {
      flags[key] = true;
    } else {
      flags[key] = next;
      i += 1;
    }
  }
  return flags;
}

function pickString(flags: Record<string, string | boolean>, key: string, fallback: string): string {
  const value = flags[key];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : fallback;
}

function pickOptionalInt(flags: Record<string, string | boolean>, key: string): number | undefined {
  const value = flags[key];
  if (typeof value !== 'string') return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function pickOptionalNonNegativeInt(flags: Record<string, string | boolean>, key: string): number | undefined {
  const value = flags[key];
  if (typeof value !== 'string') return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function pickOptionalFloat(flags: Record<string, string | boolean>, key: string): number | undefined {
  const value = flags[key];
  if (typeof value !== 'string') return undefined;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function pickOptionalNonNegativeFloat(flags: Record<string, string | boolean>, key: string): number | undefined {
  const value = flags[key];
  if (typeof value !== 'string') return undefined;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function isUncappedBudget(limit: number): boolean {
  return !Number.isFinite(limit) || limit <= 0;
}

function parseHarborCacheFlags(flags: Record<string, string | boolean>): { useBaselines: boolean; forceRerun: boolean; baselinesDir: string } {
  const forceRerun = flags['force-rerun'] === true || flags['force-rerun'] === 'true' || flags['no-cache'] === true || flags['no-cache'] === 'true';
  const disableBaselines = flags['no-use-baselines'] === true || flags['use-baselines'] === 'false' || flags['use-baselines'] === '0';
  return {
    useBaselines: !disableBaselines,
    forceRerun,
    baselinesDir: path.resolve(pickString(flags, 'baselines-dir', DEFAULT_BASELINES_ROOT)),
  };
}

function detectDefaultLocalLilkaTarball(): string | undefined {
  for (const candidate of ['dist-lilka-cli-linux/lilka-cli-linux-arm64.tar.gz', 'dist-lilka-cli-linux/lilka-cli-linux-x64.tar.gz']) {
    const resolved = path.resolve(candidate);
    if (existsSync(resolved)) return resolved;
  }
  return undefined;
}

function detectDefaultEnvFile(): string | undefined {
  const candidate = path.resolve('test/benchmarks/.env.local');
  return existsSync(candidate) ? candidate : undefined;
}

export function parseHarborSuiteArgs(argv: readonly string[]): HarborSuiteCliOptions {
  const flags = parseCliFlags(argv);
  const manifest = pickString(flags, 'manifest', 'terminal-bench-2.0-hard');
  const harnessesRaw = pickString(flags, 'harnesses', DEFAULT_HARBOR_HARNESSES.join(','));
  const harnesses = harnessesRaw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const model = pickString(flags, 'model', 'google/gemini-3-flash-preview');
  const jobsDir = path.resolve(pickString(flags, 'jobs-dir', 'test/benchmarks/results/harbor-jobs'));
  const outPath = path.resolve(pickString(flags, 'out', path.join('test/benchmarks/results', `harbor-${path.basename(manifest, '.json')}.json`)));
  const cacheFlags = parseHarborCacheFlags(flags);
  const explicitTarball = typeof flags['lilka-tarball'] === 'string' && flags['lilka-tarball'].trim() ? path.resolve(flags['lilka-tarball'].trim()) : undefined;
  const explicitEnvFile = typeof flags['env-file'] === 'string' && flags['env-file'].trim() ? path.resolve(flags['env-file'].trim()) : undefined;

  const explicitMultiplier = pickOptionalFloat(flags, 'timeout-multiplier');
  const noBudgetLimit = flags['no-budget-limit'] === true || flags['no-budget-limit'] === 'true';

  return {
    manifest,
    harnesses: harnesses.length > 0 ? harnesses : [...DEFAULT_HARBOR_HARNESSES],
    model,
    repeatsK: pickOptionalInt(flags, 'repeats-k'),
    maxTasks: pickOptionalInt(flags, 'max-tasks'),
    concurrency: pickOptionalInt(flags, 'concurrency') ?? 2,
    timeoutMultiplier: explicitMultiplier ?? 1.0,
    explicitTimeoutMultiplier: explicitMultiplier !== undefined,
    timeoutMs: flags['no-timeout'] === true ? 0 : pickOptionalNonNegativeInt(flags, 'timeout-ms'),
    maxUsdPerTask: noBudgetLimit ? 0 : pickOptionalNonNegativeFloat(flags, 'max-usd-per-task'),
    maxUsdTotal: noBudgetLimit ? 0 : pickOptionalNonNegativeFloat(flags, 'max-usd-total'),
    jobsDir,
    outPath,
    dryRun: flags['dry-run'] === true,
    ...cacheFlags,
    lilkaTarballPath: explicitTarball ?? detectDefaultLocalLilkaTarball(),
    envFilePath: explicitEnvFile ?? detectDefaultEnvFile(),
  };
}

function runDockerInfoProbe(env: NodeJS.ProcessEnv): DockerProbeOutcome {
  const proc = spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], { encoding: 'utf8', env, timeout: 5_000 });
  if (proc.status === 0) {
    return { ok: true, version: (proc.stdout ?? '').trim(), error: '' };
  }
  const firstLine = (proc.stderr ?? '').trim().split(/\r?\n/)[0] || 'Docker daemon is not running';
  return { ok: false, version: '', error: firstLine };
}

export function resolveColimaSocketCandidates(homeDir = homedir()): string[] {
  return [path.join(homeDir, '.colima', 'default', 'docker.sock'), path.join(homeDir, '.colima', 'docker.sock')];
}

function probeColimaSocketHost(params: {
  env: NodeJS.ProcessEnv;
  homeDir: string;
  checkExists: (targetPath: string) => boolean;
  probeDocker: (probeEnv: NodeJS.ProcessEnv) => DockerProbeOutcome;
}): ResolvedDockerHostStatus | null {
  const { env, homeDir, checkExists, probeDocker } = params;
  for (const sockPath of resolveColimaSocketCandidates(homeDir)) {
    if (!checkExists(sockPath)) continue;
    const colimaHost = `unix://${sockPath}`;
    const colimaProbe = probeDocker({ ...env, DOCKER_HOST: colimaHost });
    if (colimaProbe.ok) {
      return {
        dockerAvailable: true,
        dockerHost: colimaHost,
        dockerMessage: `Docker daemon ready via Colima (v${colimaProbe.version}) [${colimaHost}]`,
      };
    }
  }
  return null;
}

export function resolveDockerHostEnv(
  env: NodeJS.ProcessEnv = process.env,
  deps?: {
    homeDir?: string;
    existsSyncImpl?: (targetPath: string) => boolean;
    probeDockerImpl?: (probeEnv: NodeJS.ProcessEnv) => DockerProbeOutcome;
  },
): ResolvedDockerHostStatus {
  const probeDocker = deps?.probeDockerImpl ?? runDockerInfoProbe;
  const explicitDockerHost = env.DOCKER_HOST?.trim() || undefined;
  const initialProbe = probeDocker(env);
  if (initialProbe.ok) {
    return {
      dockerAvailable: true,
      dockerMessage: `Docker daemon ready (v${initialProbe.version})`,
      ...(explicitDockerHost ? { dockerHost: explicitDockerHost } : {}),
    };
  }

  if (!explicitDockerHost) {
    const colima = probeColimaSocketHost({
      env,
      homeDir: deps?.homeDir ?? env.HOME ?? homedir(),
      checkExists: deps?.existsSyncImpl ?? existsSync,
      probeDocker,
    });
    if (colima) return colima;
  }

  return {
    dockerAvailable: false,
    dockerMessage: initialProbe.error || 'Docker daemon is not running',
    ...(explicitDockerHost ? { dockerHost: explicitDockerHost } : {}),
  };
}

export function probeHarborPreflight(
  env: NodeJS.ProcessEnv = process.env,
  deps?: {
    homeDir?: string;
    existsSyncImpl?: (targetPath: string) => boolean;
    probeDockerImpl?: (probeEnv: NodeJS.ProcessEnv) => DockerProbeOutcome;
  },
): HarborPreflightStatus {
  const harborProc = spawnSync('harbor', ['--version'], { encoding: 'utf8', env, timeout: 5_000 });
  const harborAvailable = harborProc.status === 0;
  const harborVersion = harborAvailable ? (harborProc.stdout ?? '').trim() || null : null;
  const docker = resolveDockerHostEnv(env, deps);

  return {
    harborAvailable,
    harborVersion,
    dockerAvailable: docker.dockerAvailable,
    dockerMessage: docker.dockerMessage,
    ...(docker.dockerHost ? { dockerHost: docker.dockerHost } : {}),
  };
}

function sumObservedUsd(records: readonly NormalizedHarborRunRecord[]): number {
  let total = 0;
  for (const record of records) {
    if (typeof record.costUsdOverride === 'number' && Number.isFinite(record.costUsdOverride)) {
      total += record.costUsdOverride;
    }
  }
  return Number(total.toFixed(6));
}

const UNCAPPED_HARBOR_TIMEOUT_MULTIPLIER = 10;

function resolveEffectiveManifestAndMultiplier(
  manifest: HarborSuiteManifest,
  options: HarborSuiteCliOptions,
): { effectiveManifest: HarborSuiteManifest; timeoutMultiplier: number } {
  if (options.timeoutMs === undefined) {
    return { effectiveManifest: manifest, timeoutMultiplier: options.timeoutMultiplier };
  }
  if (options.timeoutMs <= 0) {
    return {
      effectiveManifest: { ...manifest, defaultTimeoutSec: 0 },
      timeoutMultiplier: options.explicitTimeoutMultiplier ? options.timeoutMultiplier : UNCAPPED_HARBOR_TIMEOUT_MULTIPLIER,
    };
  }
  const timeoutSec = Math.max(1, Math.ceil(options.timeoutMs / 1000));
  const derivedMultiplier =
    manifest.defaultTimeoutSec > 0 ? Math.max(0.1, Number((timeoutSec / manifest.defaultTimeoutSec).toFixed(3))) : options.timeoutMultiplier;
  return {
    effectiveManifest: { ...manifest, defaultTimeoutSec: timeoutSec },
    timeoutMultiplier: options.explicitTimeoutMultiplier ? options.timeoutMultiplier : derivedMultiplier,
  };
}

function buildPlansForManifest(
  manifest: HarborSuiteManifest,
  options: HarborSuiteCliOptions,
  provider: string,
  model: string,
): { plans: HarborSuiteRunPlan[]; repeatsK: number; maxUsdPerTask: number; maxUsdTotal: number } {
  const selectedTasks = options.maxTasks ? manifest.tasks.slice(0, options.maxTasks) : manifest.tasks;
  const taskIds = selectedTasks.map((task) => task.id);
  const repeatsK = options.repeatsK ?? manifest.repeatsK;
  const maxUsdPerTask = options.maxUsdPerTask !== undefined ? options.maxUsdPerTask : manifest.budget.maxUsdPerTask;
  const maxUsdTotal = options.maxUsdTotal !== undefined ? options.maxUsdTotal : manifest.budget.maxUsdTotal;
  const { effectiveManifest, timeoutMultiplier } = resolveEffectiveManifestAndMultiplier(manifest, options);

  const plans = options.harnesses.map((harness) =>
    buildHarborRunPlan({
      harness,
      manifest: effectiveManifest,
      taskIds,
      provider,
      model,
      repeatsK,
      concurrency: options.concurrency,
      jobsDir: options.jobsDir,
      timeoutMultiplier,
      maxUsdPerTask,
      lilkaTarballPath: options.lilkaTarballPath,
      envFilePath: options.envFilePath,
    }),
  );

  return { plans, repeatsK, maxUsdPerTask, maxUsdTotal };
}

export function buildHarborChildEnv(baseEnv: NodeJS.ProcessEnv = process.env, dockerHost?: string, cwd = process.cwd()): NodeJS.ProcessEnv {
  const pythonPath = baseEnv.PYTHONPATH ? `${cwd}${path.delimiter}${baseEnv.PYTHONPATH}` : cwd;
  return {
    ...baseEnv,
    PYTHONPATH: pythonPath,
    ...(!baseEnv.DOCKER_HOST?.trim() && dockerHost ? { DOCKER_HOST: dockerHost } : {}),
  };
}

function executeHarborPlan(plan: HarborSuiteRunPlan, dockerHost?: string): { exitCode: number; stderr: string } {
  const cwd = process.cwd();
  const proc = spawnSync(plan.command[0], plan.command.slice(1), {
    cwd,
    encoding: 'utf8',
    env: buildHarborChildEnv(process.env, dockerHost, cwd),
    stdio: 'pipe',
  });
  return {
    exitCode: proc.status ?? 1,
    stderr: (proc.stderr ?? '').trim().slice(0, 1200),
  };
}

function buildDryRunExecutions(plans: readonly HarborSuiteRunPlan[]): HarborHarnessExecutionStatus[] {
  return plans.map((plan) => ({
    harness: plan.harness,
    status: 'planned',
    exitCode: null,
    trialsCollected: 0,
    observedCostUsd: 0,
    command: plan.command,
  }));
}

function assertLivePreflight(preflight: HarborPreflightStatus): void {
  if (!preflight.harborAvailable) {
    throw new Error('Harbor CLI not found on PATH. Install with: uv tool install harbor');
  }
  if (!preflight.dockerAvailable) {
    throw new Error(`Docker daemon unavailable (${preflight.dockerMessage}). Start Docker Desktop or pass --dry-run.`);
  }
}

function buildSkippedBudgetExecution(plan: HarborSuiteRunPlan, observedTotalUsd: number, maxUsdTotal: number): HarborHarnessExecutionStatus {
  return {
    harness: plan.harness,
    status: 'skipped_budget',
    exitCode: null,
    trialsCollected: 0,
    observedCostUsd: 0,
    command: plan.command,
    error: `Skipped because cumulative observed cost ($${observedTotalUsd.toFixed(4)}) reached max_usd_total ($${maxUsdTotal.toFixed(2)})`,
  };
}

function lookupCachedHarborPlan(params: {
  plan: HarborSuiteRunPlan;
  suiteId: string;
  model: string;
  repeatsK: number;
  useBaselines: boolean;
  forceRerun: boolean;
  baselinesDir: string;
  lilkaTarballPath?: string;
  envFilePath?: string;
}): NormalizedHarborRunRecord[] | null {
  const cached = loadBaselineRuns<NormalizedHarborRunRecord>({
    suiteId: params.suiteId,
    model: params.model,
    harness: params.plan.harness,
    minTasks: params.plan.taskIds.length,
    repeatsK: params.repeatsK,
    taskIds: params.plan.taskIds,
    useBaselines: params.useBaselines,
    forceRerun: params.forceRerun,
    baselinesDir: params.baselinesDir,
  });
  return cached ? cached.runs : null;
}

function buildCachedHarborExecution(plan: HarborSuiteRunPlan, trialsCollected: number): HarborHarnessExecutionStatus {
  return {
    harness: plan.harness,
    status: 'cached',
    exitCode: 0,
    trialsCollected,
    observedCostUsd: 0,
    command: plan.command,
  };
}

function executeSingleLivePlan(params: {
  plan: HarborSuiteRunPlan;
  manifest: HarborSuiteManifest;
  provider: string;
  model: string;
  rate: ReturnType<typeof loadModelRatesFromConfig>[string] | undefined;
  baselinesDir: string;
  execPlan: (plan: HarborSuiteRunPlan) => { exitCode: number; stderr: string };
}): { execution: HarborHarnessExecutionStatus; trials: NormalizedHarborRunRecord[]; planCost: number } {
  const { plan, manifest, provider, model, rate, baselinesDir, execPlan } = params;
  const outcome = execPlan(plan);
  const trials = normalizeHarborJobDirectory(plan.jobDir, {
    harness: plan.harness,
    dataset: manifest.dataset,
    provider,
    model,
    rate,
  });
  if (outcome.exitCode === 0 && trials.length > 0 && isCacheableHarness(plan.harness)) {
    saveBaselineRuns({
      suiteId: manifest.id,
      model,
      harness: plan.harness,
      runs: trials,
      source: plan.jobName,
      baselinesDir,
    });
  }
  const planCost = sumObservedUsd(trials);
  const execution: HarborHarnessExecutionStatus = {
    harness: plan.harness,
    status: outcome.exitCode === 0 ? 'completed' : 'failed',
    exitCode: outcome.exitCode,
    trialsCollected: trials.length,
    observedCostUsd: planCost,
    command: plan.command,
    ...(outcome.exitCode !== 0 && outcome.stderr ? { error: outcome.stderr } : {}),
  };
  return { execution, trials, planCost };
}

function executePlansWithBudget(params: {
  plans: readonly HarborSuiteRunPlan[];
  manifest: HarborSuiteManifest;
  provider: string;
  model: string;
  repeatsK: number;
  rate: ReturnType<typeof loadModelRatesFromConfig>[string] | undefined;
  maxUsdTotal: number;
  useBaselines: boolean;
  forceRerun: boolean;
  baselinesDir: string;
  execPlan: (plan: HarborSuiteRunPlan) => { exitCode: number; stderr: string };
}): { executions: HarborHarnessExecutionStatus[]; runs: NormalizedHarborRunRecord[]; observedTotalUsd: number; budgetExceeded: boolean } {
  const executions: HarborHarnessExecutionStatus[] = [];
  const runs: NormalizedHarborRunRecord[] = [];
  const uncappedBudget = isUncappedBudget(params.maxUsdTotal);
  let observedTotalUsd = 0;
  let budgetExceeded = false;

  for (const plan of params.plans) {
    const cachedRuns = lookupCachedHarborPlan({
      plan,
      suiteId: params.manifest.id,
      model: params.model,
      repeatsK: params.repeatsK,
      useBaselines: params.useBaselines,
      forceRerun: params.forceRerun,
      baselinesDir: params.baselinesDir,
    });
    if (cachedRuns) {
      console.log(formatCacheHitLog({ harness: plan.harness, suiteId: params.manifest.id, model: params.model, runs: cachedRuns.length }));
      runs.push(...cachedRuns);
      executions.push(buildCachedHarborExecution(plan, cachedRuns.length));
      continue;
    }

    if (!uncappedBudget && observedTotalUsd >= params.maxUsdTotal) {
      budgetExceeded = true;
      executions.push(buildSkippedBudgetExecution(plan, observedTotalUsd, params.maxUsdTotal));
      continue;
    }

    const live = executeSingleLivePlan({
      plan,
      manifest: params.manifest,
      provider: params.provider,
      model: params.model,
      rate: params.rate,
      baselinesDir: params.baselinesDir,
      execPlan: params.execPlan,
    });
    observedTotalUsd = Number((observedTotalUsd + live.planCost).toFixed(6));
    runs.push(...live.trials);
    executions.push(live.execution);
  }

  return { executions, runs, observedTotalUsd, budgetExceeded: !uncappedBudget && (budgetExceeded || observedTotalUsd > params.maxUsdTotal) };
}

export function runHarborSuite(
  options: HarborSuiteCliOptions,
  deps?: {
    preflightFn?: () => HarborPreflightStatus;
    execPlanFn?: (plan: HarborSuiteRunPlan) => { exitCode: number; stderr: string };
  },
): HarborSuiteRunReport {
  const manifest = loadHarborManifest(options.manifest);
  const rates = loadModelRatesFromConfig();
  const { provider, model } = splitProviderAndModel(options.model, rates);
  const preflight = (deps?.preflightFn ?? probeHarborPreflight)();
  const { plans, repeatsK, maxUsdPerTask, maxUsdTotal } = buildPlansForManifest(manifest, options, provider, model);
  const estimatedMaxTotalUsd = Number(plans.reduce((acc, plan) => acc + plan.estimatedMaxCostUsd, 0).toFixed(4));

  let runResult: { executions: HarborHarnessExecutionStatus[]; runs: NormalizedHarborRunRecord[]; observedTotalUsd: number; budgetExceeded: boolean };
  if (options.dryRun) {
    runResult = { executions: buildDryRunExecutions(plans), runs: [], observedTotalUsd: 0, budgetExceeded: false };
  } else {
    const hasUncachedPlan = plans.some(
      (plan) =>
        !lookupCachedHarborPlan({
          plan,
          suiteId: manifest.id,
          model,
          repeatsK,
          useBaselines: options.useBaselines,
          forceRerun: options.forceRerun,
          baselinesDir: options.baselinesDir,
        }),
    );
    if (hasUncachedPlan) {
      assertLivePreflight(preflight);
      mkdirSync(options.jobsDir, { recursive: true });
    }
    runResult = executePlansWithBudget({
      plans,
      manifest,
      provider,
      model,
      repeatsK,
      rate: rates[model],
      maxUsdTotal,
      useBaselines: options.useBaselines,
      forceRerun: options.forceRerun,
      baselinesDir: options.baselinesDir,
      execPlan: deps?.execPlanFn ?? ((plan) => executeHarborPlan(plan, preflight.dockerHost)),
    });
  }

  const report: HarborSuiteRunReport = {
    schemaVersion: 1,
    runner: 'harbor',
    layer: 'layer1_harbor',
    manifestId: manifest.id,
    dataset: manifest.dataset,
    provider,
    model,
    generatedAt: new Date().toISOString(),
    dryRun: options.dryRun,
    preflight,
    budget: {
      maxUsdPerTask,
      maxUsdTotal,
      estimatedMaxTotalUsd,
      observedTotalUsd: runResult.observedTotalUsd,
      budgetExceeded: runResult.budgetExceeded,
    },
    plans,
    executions: runResult.executions,
    runs: runResult.runs,
  };

  if (options.outPath) {
    mkdirSync(path.dirname(options.outPath), { recursive: true });
    writeFileSync(options.outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  }
  return report;
}

if (import.meta.main) {
  const options = parseHarborSuiteArgs(process.argv.slice(2));
  const report = runHarborSuite(options);
  console.log(
    `[harbor-suite] manifest=${report.manifestId} dataset=${report.dataset} dryRun=${report.dryRun} plans=${report.plans.length} runs=${report.runs.length} out=${options.outPath}`,
  );
}
