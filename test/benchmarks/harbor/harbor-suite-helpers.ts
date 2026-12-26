import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';

export interface HarborManifestTask {
  id: string;
  category: string;
  repo?: string;
  rationale?: string;
}

export interface HarborSuiteManifest {
  schemaVersion: number;
  id: string;
  title: string;
  dataset: string;
  registrySource: string;
  verifiedAt?: string;
  unrestrictedFs: boolean;
  defaultTimeoutSec: number;
  repeatsK: number;
  budget: {
    maxUsdPerTask: number;
    maxUsdTotal: number;
  };
  tasks: HarborManifestTask[];
}

export interface HarborModelRate {
  provider: string;
  tier?: string;
  inputPer1m: number;
  cacheReadPer1m: number;
  cacheWritePer1m: number;
  outputPer1m: number;
}

export interface HarborSuiteRunPlan {
  harness: string;
  harborAgent: string;
  isCustomImportPath: boolean;
  jobName: string;
  jobDir: string;
  command: string[];
  taskIds: string[];
  estimatedMaxCostUsd: number;
}

export interface NormalizedHarborRunRecord {
  harness: string;
  layer: 'layer1_harbor';
  dataset: string;
  taskId: string;
  repeatIndex?: number;
  provider: string;
  model: string;
  passed: boolean;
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
  costUsdOverride?: number;
  retryCount?: number;
  reworkCount?: number;
}

export const LILKA_HARBOR_IMPORT_PATH = 'test.benchmarks.harbor.lilka_agent:LilkaAgent';
export const DSH_HARBOR_IMPORT_PATH = 'test.benchmarks.harbor.dsh_agent:DshAgent';

const MANIFEST_SHORTHANDS: Readonly<Record<string, string>> = {
  'terminal-bench-2.0-hard': 'test/benchmarks/harbor/manifests/terminal-bench-2.0-hard.json',
  'terminal-bench@2.0-hard': 'test/benchmarks/harbor/manifests/terminal-bench-2.0-hard.json',
  'swe-bench-pro-hard': 'test/benchmarks/harbor/manifests/swe-bench-pro-hard.json',
  'swe-bench-pro-public-hard': 'test/benchmarks/harbor/manifests/swe-bench-pro-hard.json',
  'featurebench-subset': 'test/benchmarks/harbor/manifests/featurebench-subset.json',
};

const BUILTIN_HARBOR_AGENT_MAP: Readonly<Record<string, string>> = {
  'claude-code': 'claude-code',
  codex: 'codex',
  opencode: 'opencode',
  'gemini-cli': 'gemini-cli',
  aider: 'aider',
  goose: 'goose',
  openhands: 'openhands',
  cline: 'cline-cli',
  'cline-cli': 'cline-cli',
};

export const LILKA_HARBOR_HARNESS = 'lilka-meta';

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

export function resolveManifestPath(manifestRef: string): string {
  const trimmed = manifestRef.trim();
  const mapped = MANIFEST_SHORTHANDS[trimmed];
  return path.resolve(mapped ?? trimmed);
}

function validateManifestTasks(tasks: unknown, manifestPath: string): HarborManifestTask[] {
  if (!Array.isArray(tasks) || tasks.length === 0) {
    throw new Error(`Invalid Harbor manifest at ${manifestPath}: expected non-empty tasks[]`);
  }
  const seenIds = new Set<string>();
  const validated: HarborManifestTask[] = [];
  for (const task of tasks) {
    const rec = asRecord(task);
    if (typeof rec.id !== 'string' || rec.id.length === 0) {
      throw new Error(`Invalid task entry in ${manifestPath}: missing string id`);
    }
    if (seenIds.has(rec.id)) {
      throw new Error(`Duplicate task id "${rec.id}" in ${manifestPath}`);
    }
    seenIds.add(rec.id);
    validated.push(task as HarborManifestTask);
  }
  return validated;
}

export function loadHarborManifest(manifestRef: string): HarborSuiteManifest {
  const manifestPath = resolveManifestPath(manifestRef);
  if (!existsSync(manifestPath)) {
    throw new Error(`Harbor manifest not found: ${manifestPath}`);
  }
  const parsed = JSON.parse(readFileSync(manifestPath, 'utf8')) as Partial<HarborSuiteManifest>;
  if (!parsed.id || !parsed.dataset) {
    throw new Error(`Invalid Harbor manifest at ${manifestPath}: expected id and dataset`);
  }
  const tasks = validateManifestTasks(parsed.tasks, manifestPath);
  const budget = parsed.budget;
  return {
    schemaVersion: parsed.schemaVersion ?? 1,
    id: parsed.id,
    title: parsed.title ?? parsed.id,
    dataset: parsed.dataset,
    registrySource: parsed.registrySource ?? 'harbor-registry',
    verifiedAt: parsed.verifiedAt,
    unrestrictedFs: Boolean(parsed.unrestrictedFs),
    defaultTimeoutSec: parsed.defaultTimeoutSec ?? 1200,
    repeatsK: parsed.repeatsK ?? 3,
    budget: {
      maxUsdPerTask: budget?.maxUsdPerTask ?? 2.5,
      maxUsdTotal: budget?.maxUsdTotal ?? 150.0,
    },
    tasks,
  };
}

export function loadModelRatesFromConfig(configPath = path.resolve('test/benchmarks/config.yaml')): Record<string, HarborModelRate> {
  if (!existsSync(configPath)) return {};
  const raw = asRecord(parseYaml(readFileSync(configPath, 'utf8')));
  const modelsRaw = asRecord(raw.models);
  const result: Record<string, HarborModelRate> = {};
  for (const [id, entryRaw] of Object.entries(modelsRaw)) {
    const entry = asRecord(entryRaw);
    const inputPer1m = asNumber(entry.input_per_1m, 0);
    result[id] = {
      provider: typeof entry.provider === 'string' ? entry.provider : '',
      tier: typeof entry.tier === 'string' ? entry.tier : undefined,
      inputPer1m,
      cacheReadPer1m: asNumber(entry.cache_read_per_1m, inputPer1m),
      cacheWritePer1m: asNumber(entry.cache_write_per_1m, inputPer1m),
      outputPer1m: asNumber(entry.output_per_1m, 0),
    };
  }
  return result;
}

export function splitProviderAndModel(
  modelRef: string,
  rates: Readonly<Record<string, HarborModelRate>>,
): { provider: string; model: string; qualified: string } {
  const trimmed = modelRef.trim();
  if (trimmed.includes('/')) {
    const idx = trimmed.indexOf('/');
    const provider = trimmed.slice(0, idx).toLowerCase();
    const model = trimmed.slice(idx + 1);
    return { provider, model, qualified: `${provider}/${model}` };
  }
  const configuredProvider = rates[trimmed]?.provider;
  const inferred = configuredProvider || inferProviderFromModelName(trimmed);
  return { provider: inferred, model: trimmed, qualified: `${inferred}/${trimmed}` };
}

function inferProviderFromModelName(model: string): string {
  const lower = model.toLowerCase();
  if (lower.startsWith('gemini')) return 'google';
  if (lower.startsWith('claude')) return 'anthropic';
  if (lower.startsWith('deepseek')) return 'deepseek';
  if (lower.startsWith('gpt-') || lower.startsWith('o1') || lower.startsWith('o3') || lower.startsWith('o4')) return 'openai';
  return 'google';
}

function resolveHarborModelForAgent(harness: string, provider: string, model: string): string {
  if (harness === 'gemini-cli' || harness === 'aider') {
    const mappedProvider = provider === 'google' ? 'gemini' : provider;
    return `${mappedProvider}/${model}`;
  }
  return `${provider}/${model}`;
}

function appendLilkaHarborFlags(cmd: string[], manifest: HarborSuiteManifest, lilkaTarballPath?: string): void {
  cmd.push('--agent', LILKA_HARBOR_IMPORT_PATH);
  cmd.push('--agent-kwarg', 'mode=meta');
  cmd.push('--agent-kwarg', `unrestricted_fs=${manifest.unrestrictedFs ? 'true' : 'false'}`);
  cmd.push('--agent-kwarg', `timeout_sec=${manifest.defaultTimeoutSec}`);
  if (lilkaTarballPath) {
    cmd.push('--agent-kwarg', `lilka_tarball_path=${lilkaTarballPath}`);
  }
}

export function buildHarborRunPlan(params: {
  harness: string;
  manifest: HarborSuiteManifest;
  taskIds: readonly string[];
  provider: string;
  model: string;
  repeatsK: number;
  concurrency: number;
  jobsDir: string;
  timeoutMultiplier: number;
  maxUsdPerTask: number;
  lilkaTarballPath?: string;
  envFilePath?: string;
}): HarborSuiteRunPlan {
  const { harness, manifest, taskIds, provider, model, repeatsK, concurrency, jobsDir, timeoutMultiplier, maxUsdPerTask, lilkaTarballPath, envFilePath } =
    params;
  const safeHarness = harness.replace(/[^a-zA-Z0-9_-]/g, '-');
  const jobName = `${manifest.id}-${safeHarness}`;
  const jobDir = path.join(jobsDir, jobName);
  const harborModel = resolveHarborModelForAgent(harness, provider, model);

  const command: string[] = [
    'harbor',
    'run',
    '--dataset',
    manifest.dataset,
    '--model',
    harborModel,
    '--n-samples',
    String(repeatsK),
    '--n-concurrent',
    String(concurrency),
    '--timeout-multiplier',
    String(timeoutMultiplier),
    '--jobs-dir',
    jobsDir,
    '--job-name',
    jobName,
    '--yes',
  ];

  if (envFilePath) {
    command.push('--env-file', envFilePath);
  }

  for (const taskId of taskIds) {
    command.push('--include-task-name', taskId);
  }

  let harborAgent = '';
  let isCustomImportPath = false;

  if (harness === LILKA_HARBOR_HARNESS) {
    harborAgent = LILKA_HARBOR_IMPORT_PATH;
    isCustomImportPath = true;
    appendLilkaHarborFlags(command, manifest, lilkaTarballPath);
  } else if (harness === 'dsh') {
    harborAgent = DSH_HARBOR_IMPORT_PATH;
    isCustomImportPath = true;
    command.push('--agent', DSH_HARBOR_IMPORT_PATH);
  } else {
    const mapped = BUILTIN_HARBOR_AGENT_MAP[harness];
    if (!mapped) {
      throw new Error(`Unsupported Harbor harness "${harness}".`);
    }
    harborAgent = mapped;
    command.push('--agent', mapped);
  }

  return {
    harness,
    harborAgent,
    isCustomImportPath,
    jobName,
    jobDir,
    command,
    taskIds: [...taskIds],
    estimatedMaxCostUsd: Number((taskIds.length * repeatsK * maxUsdPerTask).toFixed(4)),
  };
}

function collectTrialResultFiles(rootDir: string): string[] {
  if (!existsSync(rootDir)) return [];
  const results: string[] = [];
  const stack: string[] = [rootDir];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) continue;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile() && entry.name === 'result.json') {
        results.push(full);
      }
    }
  }
  return results.sort();
}

function estimateTrialCostUsd(inputTokens: number, cachedInputTokens: number, outputTokens: number, rate: HarborModelRate | undefined): number {
  if (!rate) return 0;
  const uncached = Math.max(0, inputTokens - cachedInputTokens);
  const usd = (uncached * rate.inputPer1m + cachedInputTokens * rate.cacheReadPer1m + outputTokens * rate.outputPer1m) / 1_000_000;
  return Number(usd.toFixed(6));
}

function extractDurationMs(trial: Record<string, unknown>, lilkaMeta: Record<string, unknown>): number {
  const fromMeta = asNumber(lilkaMeta.duration_ms, 0);
  if (fromMeta > 0) return fromMeta;
  const started = typeof trial.started_at === 'string' ? Date.parse(trial.started_at) : Number.NaN;
  const finished = typeof trial.finished_at === 'string' ? Date.parse(trial.finished_at) : Number.NaN;
  if (Number.isFinite(started) && Number.isFinite(finished) && finished >= started) {
    return Math.round(finished - started);
  }
  return 0;
}

function extractTrialTaskId(trial: Record<string, unknown>): string {
  if (typeof trial.task_name === 'string') return trial.task_name;
  if (typeof trial.task_id === 'string') return trial.task_id;
  return '';
}

function resolveTrialCostOverride(
  agentResult: Record<string, unknown>,
  tokens: { inputTokens: number; cachedInputTokens: number; outputTokens: number },
  rate?: HarborModelRate,
): number | undefined {
  if (typeof agentResult.cost_usd === 'number' && Number.isFinite(agentResult.cost_usd)) {
    return agentResult.cost_usd;
  }
  if (!rate) return undefined;
  return estimateTrialCostUsd(tokens.inputTokens, tokens.cachedInputTokens, tokens.outputTokens, rate);
}

export function normalizeHarborTrialJson(
  trialRaw: unknown,
  defaults: { harness: string; dataset: string; provider: string; model: string; rate?: HarborModelRate },
): NormalizedHarborRunRecord | null {
  const trial = asRecord(trialRaw);
  const taskId = extractTrialTaskId(trial);
  if (!taskId) return null;

  const agentResult = asRecord(trial.agent_result);
  const lilkaMeta = asRecord(asRecord(agentResult.metadata).lilka_meta);
  const rewards = asRecord(asRecord(trial.verifier_result).rewards);

  const passed = asNumber(rewards.reward, asNumber(trial.reward, 0)) >= 1;
  const hasException = Boolean(trial.exception_info);
  const agentClaimedSuccess = !hasException && asNumber(lilkaMeta.exit_code, hasException ? 1 : 0) === 0;

  const inputTokens = asNumber(agentResult.n_input_tokens, 0);
  const cachedInputTokens = asNumber(agentResult.n_cache_tokens, 0);
  const outputTokens = asNumber(agentResult.n_output_tokens, 0);

  return {
    harness: defaults.harness,
    layer: 'layer1_harbor',
    dataset: defaults.dataset,
    taskId,
    repeatIndex: typeof trial.trial_index === 'number' ? trial.trial_index : undefined,
    provider: defaults.provider,
    model: defaults.model,
    passed,
    agentClaimedSuccess,
    falsePositiveCompletion: agentClaimedSuccess && !passed,
    invariantsTotal: 0,
    invariantsFailed: 0,
    inputTokens,
    cachedInputTokens,
    cacheWriteTokens: 0,
    outputTokens,
    reasoningTokens: 0,
    firstTurnInputTokens: asNumber(lilkaMeta.first_turn_input_tokens, 0),
    durationMs: extractDurationMs(trial, lilkaMeta),
    modelCallCount: asNumber(lilkaMeta.model_call_count, 0),
    toolCallCount: asNumber(lilkaMeta.tool_call_count, 0),
    toolErrorCount: asNumber(lilkaMeta.tool_error_count, 0),
    hookMutationCount: asNumber(lilkaMeta.hook_mutations, 0),
    artifactsCreated: asNumber(lilkaMeta.artifacts_created, 0),
    artifactsModified: asNumber(lilkaMeta.artifacts_modified, 0),
    artifactsInvoked: asNumber(lilkaMeta.artifacts_invoked, 0),
    costUsdOverride: resolveTrialCostOverride(agentResult, { inputTokens, cachedInputTokens, outputTokens }, defaults.rate),
  };
}

export function normalizeHarborJobDirectory(
  jobDir: string,
  defaults: { harness: string; dataset: string; provider: string; model: string; rate?: HarborModelRate },
): NormalizedHarborRunRecord[] {
  if (!existsSync(jobDir) || !statSync(jobDir).isDirectory()) return [];
  const records: NormalizedHarborRunRecord[] = [];
  for (const filePath of collectTrialResultFiles(jobDir)) {
    try {
      const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
      const normalized = normalizeHarborTrialJson(parsed, defaults);
      if (normalized) records.push(normalized);
    } catch {
      // Skip malformed partial trial files
    }
  }
  return records;
}
