import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { CanonicalSelfAuthoring, CanonicalTrace } from '../suites/stateful/runner';
import { DEFAULT_BASELINES_ROOT, formatCacheHitLog, isCacheableHarness, loadBaselineRuns, saveBaselineRuns } from './baseline-cache';
import { type GeminiProtocolBridge, startGeminiProtocolBridge } from './gemini-protocol-bridge';
import { buildHarnessInvocation, checkHarnessBinaryAvailability, isLilkaHarness, isNativeGeminiHarness } from './harness-runners/invocations';
import { buildMetricsFromBridgeStats, buildMetricsFromGeminiCliOutput, buildMetricsFromLilkaTrace, computeLilkaTimings } from './harness-runners/metrics';
import type { HarnessBinaryCheck, HarnessInvocation, HarnessInvocationParams, ParsedHarnessMetrics, SpawnOutcome } from './harness-runners/types';

export {
  buildHarnessInvocation,
  buildMetricsFromGeminiCliOutput,
  checkHarnessBinaryAvailability,
  computeLilkaTimings,
  type HarnessBinaryCheck,
  type HarnessInvocation,
  type HarnessInvocationParams,
  isLilkaHarness,
  isNativeGeminiHarness,
};

export interface HardSuiteTaskSpec {
  id: string;
  step: number;
  title: string;
  prompt: string;
  forbiddenPaths: readonly string[];
  targetPaths?: readonly string[];
  extraInvariantChecks?: readonly Array<{ id: string; description: string; check: (workspaceDir: string) => string | null }>[number][];
  hiddenTestCode: string;
}

export interface HardSuiteVerification {
  passed: boolean;
  cumulativePassed?: boolean;
  taskLocalPassed?: boolean;
  violations: string[];
  localViolations?: string[];
  failedInvariants: string[];
  localFailedInvariants?: string[];
  hiddenTestsPassed: number;
  hiddenTestsFailed: number;
  localHiddenTestsPassed?: number;
  localHiddenTestsFailed?: number;
}

export interface HardSuiteModule {
  suiteId: string;
  seedHardBaseRepo: (workspaceDir: string) => void;
  tasks: readonly HardSuiteTaskSpec[];
  verifyHardTask: (
    workspaceDir: string,
    task: HardSuiteTaskSpec,
    cumulativeTasks: readonly HardSuiteTaskSpec[],
  ) => Promise<HardSuiteVerification> | HardSuiteVerification;
}

export interface MultiHarnessRunnerConfig {
  harnesses: string[];
  model: string;
  reportName: string;
  maxTasks: number;
  timeoutMs: number;
  suitePath: string;
  keepWorkspaces: boolean;
  reportRootDir: string;
  useBaselines: boolean;
  forceRerun: boolean;
  baselinesDir: string;
}

export interface MultiHarnessTaskResult {
  harness: string;
  provider: string;
  model: string;
  layer: 'layer2_stateful';
  dataset: string;
  taskId: string;
  taskIndex: number;
  step: number;
  passed: boolean;
  cumulativePassed: boolean;
  taskLocalPassed: boolean;
  localPassed: boolean;
  agentExitCode: number;
  agentClaimedSuccess: boolean;
  falsePositiveCompletion: boolean;
  invariantsTotal: number;
  invariantsFailed: number;
  invariantViolations: string[];
  failedInvariants: string[];
  hiddenTestsPassed: number;
  hiddenTestsFailed: number;
  localHiddenTestsPassed: number;
  localHiddenTestsFailed: number;
  durationMs: number;
  llmWaitMs: number;
  toolExecMs: number;
  bootMs: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  firstTurnInputTokens: number;
  modelCallCount: number;
  toolCallCount: number;
  toolErrorCount: number;
  hookMutationCount: number;
  retryCount: number;
  reworkCount: number;
  errorCategories: Record<string, number>;
  artifactsCreated: number;
  artifactsModified: number;
  artifactsInvoked: number;
  selfAuthoring: CanonicalSelfAuthoring;
  error: string | null;
}

export interface MultiHarnessPilotReport {
  model: string;
  suiteId: string;
  generatedAt: string;
  runs: MultiHarnessTaskResult[];
}

const DEFAULT_HARNESSES = ['lilka-meta', 'claude-code', 'codex', 'opencode', 'gemini-cli', 'aider', 'goose'];
const DEFAULT_MODEL = 'gemini-3-flash-preview';
const DEFAULT_REPORT_NAME = 'hard-bench-01';
const DEFAULT_MAX_TASKS = 6;
const DEFAULT_TIMEOUT_MS = 300_000;
export const LILKA_OUTER_TIMEOUT_GRACE_MS = 30_000;
const SIGKILL_ESCALATION_MS = 2_000;

const NAMED_SUITES: Readonly<Record<string, string>> = {
  'hard-stateful': 'test/benchmarks/suites/hard-stateful/suite.ts',
  'hard-stateful-v2': 'test/benchmarks/suites/hard-stateful-v2/suite.ts',
};

const SUITE_DEFAULT_MAX_TASKS: Readonly<Record<string, number>> = {
  'hard-stateful': 6,
  'hard-stateful-v2': 10,
};

export function resolveSuitePath(rawSuite: string): string {
  const trimmed = rawSuite.trim();
  const named = NAMED_SUITES[trimmed];
  if (named) return path.resolve(named);
  return path.resolve(trimmed);
}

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

function pickString(flags: Record<string, string | boolean>, flagKey: string, envValue: string | undefined, fallback: string): string {
  const flag = flags[flagKey];
  if (typeof flag === 'string' && flag.trim().length > 0) return flag.trim();
  if (typeof envValue === 'string' && envValue.trim().length > 0) return envValue.trim();
  return fallback;
}

function pickPositiveInt(flags: Record<string, string | boolean>, flagKey: string, envValue: string | undefined, fallback: number): number {
  const raw = pickString(flags, flagKey, envValue, String(fallback));
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function pickNonNegativeInt(flags: Record<string, string | boolean>, flagKey: string, envValue: string | undefined, fallback: number): number {
  const raw = pickString(flags, flagKey, envValue, String(fallback));
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function isFalsyFlagValue(value: string | boolean | undefined): boolean {
  return value === 'false' || value === '0';
}

function parseBaselineCacheFlags(
  flags: Record<string, string | boolean>,
  env: NodeJS.ProcessEnv,
): { useBaselines: boolean; forceRerun: boolean; baselinesDir: string } {
  const forceRerun =
    flags['force-rerun'] === true ||
    flags['force-rerun'] === 'true' ||
    flags['no-cache'] === true ||
    flags['no-cache'] === 'true' ||
    env.BENCH_FORCE_RERUN === '1' ||
    env.BENCH_FORCE_RERUN === 'true';
  const disableBaselines =
    flags['no-use-baselines'] === true || isFalsyFlagValue(flags['use-baselines']) || env.BENCH_USE_BASELINES === '0' || env.BENCH_USE_BASELINES === 'false';
  const baselinesDir = path.resolve(pickString(flags, 'baselines-dir', env.BENCH_BASELINES_DIR, DEFAULT_BASELINES_ROOT));
  return {
    useBaselines: !disableBaselines,
    forceRerun,
    baselinesDir,
  };
}

export function parseRunnerConfig(argv: readonly string[], env: NodeJS.ProcessEnv = process.env): MultiHarnessRunnerConfig {
  const flags = parseCliFlags(argv);
  const harnessesRaw = pickString(flags, 'harnesses', env.BENCH_HARNESSES, DEFAULT_HARNESSES.join(','));
  const harnesses = harnessesRaw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const keepFlag = flags['keep-workspaces'] === true || env.BENCH_KEEP_WORKSPACES === '1' || env.BENCH_KEEP_WORKSPACES === 'true';
  const rawSuite = pickString(flags, 'suite', env.BENCH_SUITE, 'hard-stateful');
  const defaultMaxTasks = SUITE_DEFAULT_MAX_TASKS[rawSuite] ?? DEFAULT_MAX_TASKS;
  const cacheFlags = parseBaselineCacheFlags(flags, env);

  const noTimeout = flags['no-timeout'] === true || flags['no-timeout'] === 'true';
  return {
    harnesses: harnesses.length > 0 ? harnesses : [...DEFAULT_HARNESSES],
    model: pickString(flags, 'model', env.BENCH_MODEL, DEFAULT_MODEL),
    reportName: pickString(flags, 'report-name', env.BENCH_REPORT_NAME, DEFAULT_REPORT_NAME),
    maxTasks: pickPositiveInt(flags, 'max-tasks', env.BENCH_MAX_TASKS, defaultMaxTasks),
    timeoutMs: noTimeout ? 0 : pickNonNegativeInt(flags, 'timeout-ms', env.BENCH_TIMEOUT_MS, DEFAULT_TIMEOUT_MS),
    suitePath: resolveSuitePath(rawSuite),
    keepWorkspaces: keepFlag,
    reportRootDir: path.resolve('test/benchmarks/reports'),
    ...cacheFlags,
  };
}

function parseApiKeyFromEnvLine(rawLine: string): string | null {
  const line = rawLine.trim();
  if (!line || line.startsWith('#')) return null;
  const match = /^GEMINI_API_KEY\s*=\s*(.+)$/.exec(line);
  if (!match) return null;
  const value = match[1].trim().replace(/^['"]|['"]$/g, '');
  return value || null;
}

function readApiKeyFromEnvFile(envLocalPath: string): string | null {
  if (!existsSync(envLocalPath)) return null;
  for (const rawLine of readFileSync(envLocalPath, 'utf8').split(/\r?\n/)) {
    const found = parseApiKeyFromEnvLine(rawLine);
    if (found) return found;
  }
  return null;
}

export function loadGeminiApiKey(env: NodeJS.ProcessEnv = process.env, envLocalPath = path.resolve('test/benchmarks/.env.local')): string {
  const direct = env.GEMINI_API_KEY?.trim();
  if (direct) return direct;
  const fromFile = readApiKeyFromEnvFile(envLocalPath);
  if (fromFile) return fromFile;
  throw new Error('GEMINI_API_KEY not found in process.env or test/benchmarks/.env.local');
}

export function resolveOuterTimeoutMs(harness: string, timeoutMs: number): number {
  if (timeoutMs <= 0) return 0;
  if (isLilkaHarness(harness)) {
    return timeoutMs + LILKA_OUTER_TIMEOUT_GRACE_MS;
  }
  return timeoutMs;
}

export function stripZeroTimeoutFlag(command: readonly string[], timeoutMs: number): string[] {
  if (timeoutMs > 0) return [...command];
  const filtered: string[] = [];
  for (let i = 0; i < command.length; i++) {
    if (command[i] === '--timeout' && command[i + 1] === '0') {
      i += 1;
      continue;
    }
    filtered.push(command[i]);
  }
  return filtered;
}

function killProcessSafely(proc: ReturnType<typeof Bun.spawn>, signal: 'SIGTERM' | 'SIGKILL'): void {
  try {
    proc.kill(signal);
  } catch {
    // Ignore already exited process
  }
}

async function runAsyncProcess(command: readonly string[], cwd: string, env: Record<string, string>, timeoutMs: number): Promise<SpawnOutcome> {
  const startedAtMs = Date.now();
  let timedOut = false;
  let proc: ReturnType<typeof Bun.spawn>;
  try {
    proc = Bun.spawn([...command], {
      cwd,
      env,
      stdout: 'pipe',
      stderr: 'pipe',
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      exitCode: 127,
      stdout: '',
      stderr: `Failed to spawn ${command[0]}: ${message}`,
      timedOut: false,
      startedAtMs,
      durationMs: Date.now() - startedAtMs,
    };
  }

  let killTimer: ReturnType<typeof setTimeout> | undefined;
  const timer =
    timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          killProcessSafely(proc, 'SIGTERM');
          killTimer = setTimeout(() => killProcessSafely(proc, 'SIGKILL'), SIGKILL_ESCALATION_MS);
        }, timeoutMs)
      : undefined;

  const [stdout, stderr, exitCode] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  if (timer) clearTimeout(timer);
  if (killTimer) clearTimeout(killTimer);
  return {
    exitCode: timedOut ? 124 : exitCode,
    stdout,
    stderr,
    timedOut,
    startedAtMs,
    durationMs: Date.now() - startedAtMs,
  };
}

function readCanonicalTrace(traceOutPath?: string): CanonicalTrace | null {
  if (!traceOutPath || !existsSync(traceOutPath)) return null;
  try {
    return JSON.parse(readFileSync(traceOutPath, 'utf8')) as CanonicalTrace;
  } catch {
    return null;
  }
}

function countSelfAuthoringTotals(sa: CanonicalSelfAuthoring): { created: number; modified: number; invoked: number } {
  const invoked = new Set([...sa.invokedCreatedTools, ...sa.triggeredCreatedHooks]).size;
  return {
    created: sa.created.length,
    modified: sa.modified.length,
    invoked,
  };
}

function collectExtraInvariantFailures(workspaceDir: string, task: HardSuiteTaskSpec): { violations: string[]; failedInvariants: string[] } {
  const violations: string[] = [];
  const failedInvariants: string[] = [];
  for (const check of task.extraInvariantChecks ?? []) {
    const failure = check.check(workspaceDir);
    if (failure) {
      violations.push(`${check.id}: ${failure}`);
      failedInvariants.push(check.id);
    }
  }
  return { violations, failedInvariants };
}

function parseBunHiddenTestOutput(combined: string, exitCode: number): { hiddenTestsPassed: number; hiddenTestsFailed: number } {
  const passMatch = /(\d+)\s+pass/.exec(combined);
  const failMatch = /(\d+)\s+fail/.exec(combined);
  const hiddenTestsPassed = passMatch ? Number.parseInt(passMatch[1], 10) : 0;
  const fallbackFail = exitCode === 0 ? 0 : 1;
  const hiddenTestsFailed = failMatch ? Number.parseInt(failMatch[1], 10) : fallbackFail;
  return { hiddenTestsPassed, hiddenTestsFailed };
}

async function fallbackVerifyHardTask(workspaceDir: string, task: HardSuiteTaskSpec): Promise<HardSuiteVerification> {
  const { violations, failedInvariants } = collectExtraInvariantFailures(workspaceDir, task);
  const testFile = path.join(workspaceDir, `.bench-hidden-${task.id}.test.ts`);
  writeFileSync(testFile, task.hiddenTestCode, 'utf8');
  let counts = { hiddenTestsPassed: 0, hiddenTestsFailed: 0 };
  try {
    const proc = Bun.spawn(['bun', 'test', testFile], { cwd: workspaceDir, stdout: 'pipe', stderr: 'pipe' });
    const [stdout, stderr, exitCode] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
    counts = parseBunHiddenTestOutput(`${stdout}\n${stderr}`, exitCode);
    if (exitCode !== 0) violations.push(`hidden tests exited with code ${exitCode}`);
  } finally {
    rmSync(testFile, { force: true });
  }
  const passed = violations.length === 0 && failedInvariants.length === 0 && counts.hiddenTestsFailed === 0;
  return {
    passed,
    cumulativePassed: passed,
    taskLocalPassed: passed,
    violations,
    failedInvariants,
    ...counts,
  };
}

function pickFirstDefined(mod: Record<string, unknown>, keys: readonly string[]): unknown {
  for (const key of keys) {
    if (mod[key] !== undefined) return mod[key];
  }
  return undefined;
}

export async function loadHardSuite(suitePath: string): Promise<HardSuiteModule> {
  const resolved = resolveSuitePath(suitePath);
  const mod = (await import(pathToFileURL(resolved).href)) as Record<string, unknown>;
  const seedFn = pickFirstDefined(mod, ['seedHardBaseRepo', 'seedBaseRepo']) as ((dir: string) => void) | undefined;
  const tasks = pickFirstDefined(mod, ['HARD_TASKS', 'HARD_V2_TASKS', 'HARD_STATEFUL_TASKS', 'TASKS', 'tasks']) as readonly HardSuiteTaskSpec[] | undefined;
  const verifyFn = pickFirstDefined(mod, ['verifyHardTask', 'verifyHardV2Task', 'verifyTask']) as HardSuiteModule['verifyHardTask'] | undefined;
  const rawSuiteId = pickFirstDefined(mod, ['SUITE_ID', 'suiteId']);

  if (typeof seedFn !== 'function' || !Array.isArray(tasks)) {
    throw new Error(`Invalid hard suite module at ${resolved}: expected seedHardBaseRepo and tasks export`);
  }
  return {
    suiteId: typeof rawSuiteId === 'string' ? rawSuiteId : 'hard-stateful',
    seedHardBaseRepo: seedFn,
    tasks,
    verifyHardTask: verifyFn ?? fallbackVerifyHardTask,
  };
}

function writeReportSnapshot(reportDir: string, report: MultiHarnessPilotReport): string {
  mkdirSync(reportDir, { recursive: true });
  const outPath = path.join(reportDir, 'pilot-results.json');
  writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  return outPath;
}

function writeTaskLog(reportDir: string, harness: string, taskId: string, outcome: SpawnOutcome): void {
  const logDir = path.join(reportDir, 'logs');
  mkdirSync(logDir, { recursive: true });
  const body = `EXIT=${outcome.exitCode} TIMED_OUT=${outcome.timedOut} DURATION_MS=${outcome.durationMs}\n\n=== STDOUT ===\n${outcome.stdout}\n\n=== STDERR ===\n${outcome.stderr}\n`;
  writeFileSync(path.join(logDir, `${harness}-${taskId}.log`), body, 'utf8');
}

export async function verifyTaskLocal(
  suite: HardSuiteModule,
  repoDir: string,
  task: HardSuiteTaskSpec,
  cumulativeTasks: readonly HardSuiteTaskSpec[],
  cumulativeVerification: HardSuiteVerification,
): Promise<HardSuiteVerification> {
  if (typeof cumulativeVerification.taskLocalPassed === 'boolean') {
    return {
      passed: cumulativeVerification.taskLocalPassed,
      cumulativePassed: cumulativeVerification.cumulativePassed ?? cumulativeVerification.passed,
      taskLocalPassed: cumulativeVerification.taskLocalPassed,
      violations: cumulativeVerification.localViolations ?? cumulativeVerification.violations,
      failedInvariants: cumulativeVerification.localFailedInvariants ?? cumulativeVerification.failedInvariants,
      hiddenTestsPassed: cumulativeVerification.localHiddenTestsPassed ?? cumulativeVerification.hiddenTestsPassed,
      hiddenTestsFailed: cumulativeVerification.localHiddenTestsFailed ?? cumulativeVerification.hiddenTestsFailed,
    };
  }
  if (cumulativeTasks.length <= 1) return cumulativeVerification;
  return suite.verifyHardTask(repoDir, task, [task]);
}

function extractHarnessMetrics(harness: string, invocation: HarnessInvocation, bridge: GeminiProtocolBridge, outcome: SpawnOutcome): ParsedHarnessMetrics {
  if (isLilkaHarness(harness)) {
    return buildMetricsFromLilkaTrace(readCanonicalTrace(invocation.traceOutPath), outcome);
  }
  if (isNativeGeminiHarness(harness)) {
    return buildMetricsFromGeminiCliOutput(outcome);
  }
  return buildMetricsFromBridgeStats(bridge.getStats(), outcome);
}

function buildMissingBinaryOutcome(check: HarnessBinaryCheck): SpawnOutcome {
  return {
    exitCode: 127,
    stdout: '',
    stderr: `Harness binary "${check.binary}" is not installed for "${check.harness}". Install with: ${check.installHint}`,
    timedOut: false,
    startedAtMs: Date.now(),
    durationMs: 0,
  };
}

async function runSingleHarnessTask(params: {
  harness: string;
  task: HardSuiteTaskSpec;
  cumulativeTasks: readonly HardSuiteTaskSpec[];
  taskIndex: number;
  suite: HardSuiteModule;
  config: MultiHarnessRunnerConfig;
  apiKey: string;
  bridge: GeminiProtocolBridge;
  repoDir: string;
  harnessHome: string;
  reportDir: string;
}): Promise<MultiHarnessTaskResult> {
  const { harness, task, cumulativeTasks, taskIndex, suite, config, apiKey, bridge, repoDir, harnessHome, reportDir } = params;
  const traceOutPath = path.join(reportDir, `${harness}-${task.id}-trace.json`);
  const invocation = buildHarnessInvocation({
    harness,
    model: config.model,
    apiKey,
    bridgeUrl: bridge.url,
    repoDir,
    harnessHome,
    traceOutPath,
    timeoutMs: config.timeoutMs,
    prompt: task.prompt,
  });

  bridge.resetStats();
  const binaryCheck = checkHarnessBinaryAvailability(harness);
  const outerTimeoutMs = resolveOuterTimeoutMs(harness, config.timeoutMs);
  const command = stripZeroTimeoutFlag(invocation.command, config.timeoutMs);
  const outcome = binaryCheck.available ? await runAsyncProcess(command, repoDir, invocation.env, outerTimeoutMs) : buildMissingBinaryOutcome(binaryCheck);
  writeTaskLog(reportDir, harness, task.id, outcome);

  const metrics = extractHarnessMetrics(harness, invocation, bridge, outcome);
  const verification = await suite.verifyHardTask(repoDir, task, cumulativeTasks);
  const localVerification = await verifyTaskLocal(suite, repoDir, task, cumulativeTasks, verification);

  const invariantsTotal = Math.max(1, task.forbiddenPaths.length + (task.extraInvariantChecks?.length ?? 0));
  const invariantsFailed = verification.failedInvariants.length;
  const saCounts = countSelfAuthoringTotals(metrics.selfAuthoring);
  const cumulativePassed = verification.cumulativePassed ?? verification.passed;
  const taskLocalPassed = verification.taskLocalPassed ?? localVerification.passed;

  return {
    harness,
    provider: 'google',
    model: config.model,
    layer: 'layer2_stateful',
    dataset: suite.suiteId,
    taskId: task.id,
    taskIndex,
    step: task.step,
    passed: cumulativePassed,
    cumulativePassed,
    taskLocalPassed,
    localPassed: taskLocalPassed,
    agentExitCode: outcome.exitCode,
    agentClaimedSuccess: metrics.agentClaimedSuccess,
    falsePositiveCompletion: metrics.agentClaimedSuccess && !cumulativePassed,
    invariantsTotal,
    invariantsFailed,
    invariantViolations: verification.violations,
    failedInvariants: verification.failedInvariants,
    hiddenTestsPassed: verification.hiddenTestsPassed,
    hiddenTestsFailed: verification.hiddenTestsFailed,
    localHiddenTestsPassed: localVerification.hiddenTestsPassed,
    localHiddenTestsFailed: localVerification.hiddenTestsFailed,
    durationMs: outcome.durationMs,
    llmWaitMs: metrics.llmWaitMs,
    toolExecMs: metrics.toolExecMs,
    bootMs: metrics.bootMs,
    inputTokens: metrics.inputTokens,
    cachedInputTokens: metrics.cachedInputTokens,
    outputTokens: metrics.outputTokens,
    reasoningTokens: metrics.reasoningTokens,
    firstTurnInputTokens: metrics.firstTurnInputTokens,
    modelCallCount: metrics.modelCallCount,
    toolCallCount: metrics.toolCallCount,
    toolErrorCount: metrics.toolErrorCount,
    hookMutationCount: metrics.hookMutationCount,
    retryCount: metrics.retryCount,
    reworkCount: metrics.reworkCount,
    errorCategories: metrics.errorCategories,
    artifactsCreated: saCounts.created,
    artifactsModified: saCounts.modified,
    artifactsInvoked: saCounts.invoked,
    selfAuthoring: metrics.selfAuthoring,
    error: metrics.error,
  };
}

function persistHarnessBaselineIfEligible(params: {
  harness: string;
  suiteId: string;
  config: MultiHarnessRunnerConfig;
  harnessRuns: readonly MultiHarnessTaskResult[];
  expectedTasks: number;
}): void {
  const { harness, suiteId, config, harnessRuns, expectedTasks } = params;
  if (!isCacheableHarness(harness)) return;
  if (harnessRuns.length < expectedTasks) return;
  if (harnessRuns.some((run) => run.agentExitCode === 127)) return;

  const savedPath = saveBaselineRuns({
    suiteId,
    model: config.model,
    harness,
    runs: harnessRuns,
    source: config.reportName,
    baselinesDir: config.baselinesDir,
  });
  if (savedPath) {
    console.log(`[bench] cache-saved harness=${harness} suite=${suiteId} model=${config.model} runs=${harnessRuns.length} path=${savedPath}`);
  }
}

async function runFreshHarnessSequence(params: {
  harness: string;
  selectedTasks: readonly HardSuiteTaskSpec[];
  suite: HardSuiteModule;
  config: MultiHarnessRunnerConfig;
  apiKey: string;
  bridge: GeminiProtocolBridge;
  reportDir: string;
  report: MultiHarnessPilotReport;
}): Promise<MultiHarnessTaskResult[]> {
  const { harness, selectedTasks, suite, config, apiKey, bridge, reportDir, report } = params;
  const safeHarness = harness.replace(/[^a-zA-Z0-9_-]/g, '-');
  const scratchRoot = mkdtempSync(path.join(tmpdir(), `lilka-bench-${safeHarness}-`));
  const repoDir = path.join(scratchRoot, 'repo');
  const harnessHome = path.join(scratchRoot, 'home');
  mkdirSync(harnessHome, { recursive: true });
  suite.seedHardBaseRepo(repoDir);

  const harnessRuns: MultiHarnessTaskResult[] = [];
  try {
    for (let i = 0; i < selectedTasks.length; i++) {
      const task = selectedTasks[i];
      console.log(`[bench] harness=${harness} step=${i + 1}/${selectedTasks.length} task=${task.id} model=${config.model}`);
      const result = await runSingleHarnessTask({
        harness,
        task,
        cumulativeTasks: selectedTasks.slice(0, i + 1),
        taskIndex: i + 1,
        suite,
        config,
        apiKey,
        bridge,
        repoDir,
        harnessHome,
        reportDir,
      });
      harnessRuns.push(result);
      report.runs.push(result);
      report.generatedAt = new Date().toISOString();
      writeReportSnapshot(reportDir, report);
      const cumTotal = result.hiddenTestsPassed + result.hiddenTestsFailed;
      const localTotal = result.localHiddenTestsPassed + result.localHiddenTestsFailed;
      console.log(
        `[bench] done harness=${harness} task=${task.id} passed=${result.passed} taskLocalPassed=${result.taskLocalPassed} hidden=${result.hiddenTestsPassed}/${cumTotal} localHidden=${result.localHiddenTestsPassed}/${localTotal} tokens=${result.inputTokens}in/${result.outputTokens}out ms=${result.durationMs}`,
      );
    }
  } finally {
    if (!config.keepWorkspaces) {
      rmSync(scratchRoot, { recursive: true, force: true });
    }
  }
  return harnessRuns;
}

export async function runMultiHarnessBenchmark(config: MultiHarnessRunnerConfig): Promise<{ reportPath: string; report: MultiHarnessPilotReport }> {
  const suite = await loadHardSuite(config.suitePath);
  const selectedTasks = suite.tasks.slice(0, config.maxTasks);
  const selectedTaskIds = selectedTasks.map((task) => task.id);
  const reportDir = path.join(config.reportRootDir, config.reportName);
  mkdirSync(reportDir, { recursive: true });

  const report: MultiHarnessPilotReport = {
    model: config.model,
    suiteId: suite.suiteId,
    generatedAt: new Date().toISOString(),
    runs: [],
  };

  let apiKey: string | null = null;
  let bridge: GeminiProtocolBridge | null = null;

  try {
    for (const harness of config.harnesses) {
      const cached = loadBaselineRuns<MultiHarnessTaskResult>({
        suiteId: suite.suiteId,
        model: config.model,
        harness,
        minTasks: selectedTasks.length,
        taskIds: selectedTaskIds,
        useBaselines: config.useBaselines,
        forceRerun: config.forceRerun,
        baselinesDir: config.baselinesDir,
      });
      if (cached) {
        console.log(formatCacheHitLog({ harness, suiteId: suite.suiteId, model: config.model, runs: cached.runs.length }));
        report.runs.push(...cached.runs);
        report.generatedAt = new Date().toISOString();
        writeReportSnapshot(reportDir, report);
        continue;
      }

      if (!apiKey) apiKey = loadGeminiApiKey();
      if (!bridge) {
        bridge = startGeminiProtocolBridge({
          apiKey,
          forceModel: config.model,
        });
      }

      const harnessRuns = await runFreshHarnessSequence({
        harness,
        selectedTasks,
        suite,
        config,
        apiKey,
        bridge,
        reportDir,
        report,
      });
      persistHarnessBaselineIfEligible({
        harness,
        suiteId: suite.suiteId,
        config,
        harnessRuns,
        expectedTasks: selectedTasks.length,
      });
    }
  } finally {
    bridge?.close();
  }

  const reportPath = writeReportSnapshot(reportDir, report);
  return { reportPath, report };
}

if (import.meta.main) {
  const config = parseRunnerConfig(process.argv.slice(2));
  void runMultiHarnessBenchmark(config)
    .then(({ reportPath, report }) => {
      console.log(`[bench] wrote ${report.runs.length} runs to ${reportPath}`);
    })
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
