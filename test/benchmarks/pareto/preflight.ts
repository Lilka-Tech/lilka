import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { type BenchmarkConfig, computeEffectiveCostUsd, loadBenchmarkConfig, type ModelPricing, resolveModelPricing } from '../analyze';
import {
  buildCellId,
  DEFAULT_TIER_CANDIDATES,
  FALLBACK_MODEL_PRICING,
  MODEL_TIERS,
  type ModelTier,
  type ParetoBudgetGuard,
  type ParetoCellPlan,
  type ParetoSuiteTarget,
  resolveSuiteDescriptor,
  type SuiteDescriptor,
  sanitizeCellId,
  TIER_FALLBACK_PRICING,
} from './types';

export type ApiKeySource = 'env' | 'env_local' | 'missing';

export interface GeminiCatalogModel {
  id: string;
  displayName: string;
  supportedGenerationMethods: string[];
  inputTokenLimit?: number;
  outputTokenLimit?: number;
}

export interface ModelProbeResult {
  modelId: string;
  inCatalog: boolean;
  liveProbed: boolean;
  httpStatus: number | null;
  ok: boolean;
  latencyMs: number;
  error?: string;
}

export interface TierResolution {
  tier: ModelTier;
  requestedCandidates: string[];
  selectedModel: string | null;
  liveVerified: boolean;
  httpStatus: number | null;
  pricing: ModelPricing;
  probes: ModelProbeResult[];
  reason: string;
}

export interface BinaryProbeStatus {
  name: string;
  available: boolean;
  path: string | null;
  version: string | null;
  daemonReady?: boolean;
  dockerHost?: string;
  note?: string;
}

export interface HarborPreflightProbeResult {
  harborAvailable: boolean;
  dockerAvailable: boolean;
  dockerDaemonReady: boolean;
  dockerHost?: string;
  note?: string;
}

export interface HarnessReadiness {
  harness: string;
  ready: boolean;
  requiredBinaries: string[];
  missingBinaries: string[];
  note?: string;
}

export interface MatrixCostEstimate {
  suite: string;
  tasksPerCell: number;
  cellCount: number;
  totalExpectedUsd: number;
  totalWorstCaseUsd: number;
  maxCellWorstCaseUsd: number;
  exceedsMaxUsdTotal: boolean;
  exceedsMaxUsdPerCell: boolean;
  cells: ParetoCellPlan[];
}

export interface PreflightReport {
  checkedAt: string;
  apiKeyPresent: boolean;
  apiKeySource: ApiKeySource;
  catalogCount: number;
  catalogFlashLiteModels: string[];
  catalogFlashModels: string[];
  catalogProModels: string[];
  catalogError?: string;
  tiers: Record<ModelTier, TierResolution>;
  binaries: BinaryProbeStatus[];
  harnesses: HarnessReadiness[];
  suiteReady: boolean;
  suiteReadinessNote?: string;
  costEstimate: MatrixCostEstimate;
}

export interface PreflightOptions {
  suite: ParetoSuiteTarget;
  tiers: readonly ModelTier[];
  modelOverrides?: Partial<Record<ModelTier, string>>;
  harnesses: readonly string[];
  repeats: number;
  budget: ParetoBudgetGuard;
  maxTasks?: number;
  configPath?: string;
  env?: NodeJS.ProcessEnv;
  envLocalPath?: string;
  skipLiveProbe?: boolean;
  fetchImpl?: typeof fetch;
  probeBinaryImpl?: (binary: string) => BinaryProbeStatus;
}

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const PROBE_TIMEOUT_MS = 15_000;
const LOCAL_BINARIES = ['bun', 'claude', 'opencode', 'bunx', 'aider', 'goose', 'harbor', 'docker'] as const;

const EXCLUDED_MODEL_SUBSTRINGS = ['tts', 'audio', 'image', 'embedding', 'robotics', 'computer-use', 'aqa', 'bisheng', 'veo', 'imagen'];

function roundUsd(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function scrubSecret(text: string, secret: string | null): string {
  if (!secret || secret.length < 4) return text;
  return text.split(secret).join('[REDACTED]');
}

function parseEnvFileMap(envLocalPath: string): Record<string, string> {
  if (!existsSync(envLocalPath)) return {};
  const result: Record<string, string> = {};
  for (const rawLine of readFileSync(envLocalPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    const value = line
      .slice(eqIndex + 1)
      .trim()
      .replace(/^['"]|['"]$/g, '');
    if (key && value) result[key] = value;
  }
  return result;
}

export function resolveGeminiApiKeyMeta(
  env: NodeJS.ProcessEnv = process.env,
  envLocalPath = path.resolve('test/benchmarks/.env.local'),
): { apiKey: string | null; source: ApiKeySource } {
  const fromEnv = env.GEMINI_API_KEY?.trim() || env.GOOGLE_GENERATIVE_AI_API_KEY?.trim();
  if (fromEnv) return { apiKey: fromEnv, source: 'env' };
  const fileVars = parseEnvFileMap(envLocalPath);
  const fromFile = fileVars.GEMINI_API_KEY?.trim() || fileVars.GOOGLE_GENERATIVE_AI_API_KEY?.trim();
  if (fromFile) return { apiKey: fromFile, source: 'env_local' };
  return { apiKey: null, source: 'missing' };
}

export function resolveParetoModelPricing(modelId: string, tier: ModelTier, configModels: Readonly<Record<string, ModelPricing>>): ModelPricing {
  const fromConfig = resolveModelPricing(modelId, configModels);
  if (fromConfig.inputPer1m > 0 || fromConfig.outputPer1m > 0) return fromConfig;
  const fromFallback = resolveModelPricing(modelId, FALLBACK_MODEL_PRICING);
  if (fromFallback.inputPer1m > 0 || fromFallback.outputPer1m > 0) return fromFallback;
  return TIER_FALLBACK_PRICING[tier];
}

function isTextChatGeminiModel(model: GeminiCatalogModel): boolean {
  const idLower = model.id.toLowerCase();
  if (!idLower.startsWith('gemini-')) return false;
  if (!model.supportedGenerationMethods.includes('generateContent')) return false;
  return !EXCLUDED_MODEL_SUBSTRINGS.some((token) => idLower.includes(token));
}

function asOptionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}

function asStringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function stripModelsPrefix(rawName: unknown): string {
  if (typeof rawName !== 'string') return '';
  return rawName.startsWith('models/') ? rawName.slice('models/'.length) : rawName;
}

function normalizeCatalogEntry(raw: unknown): GeminiCatalogModel | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = stripModelsPrefix(obj.name);
  if (!id) return null;
  return {
    id,
    displayName: typeof obj.displayName === 'string' ? obj.displayName : id,
    supportedGenerationMethods: asStringList(obj.supportedGenerationMethods),
    inputTokenLimit: asOptionalNumber(obj.inputTokenLimit),
    outputTokenLimit: asOptionalNumber(obj.outputTokenLimit),
  };
}

export async function fetchGeminiModelCatalog(apiKey: string, fetchImpl: typeof fetch = fetch): Promise<{ models: GeminiCatalogModel[]; error?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const response = await fetchImpl(`${GEMINI_API_BASE}/models?pageSize=200`, {
      method: 'GET',
      headers: { 'x-goog-api-key': apiKey },
      signal: controller.signal,
    });
    if (!response.ok) {
      return { models: [], error: `HTTP ${response.status} listing /v1beta/models` };
    }
    const body = (await response.json()) as { models?: unknown[] };
    const entries = Array.isArray(body.models) ? body.models : [];
    const models = entries.map(normalizeCatalogEntry).filter((item): item is GeminiCatalogModel => item !== null && isTextChatGeminiModel(item));
    return { models };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return { models: [], error: scrubSecret(msg, apiKey) };
  } finally {
    clearTimeout(timer);
  }
}

export async function probeGeminiGenerateContent(
  modelId: string,
  apiKey: string,
  inCatalog: boolean,
  fetchImpl: typeof fetch = fetch,
): Promise<ModelProbeResult> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const response = await fetchImpl(`${GEMINI_API_BASE}/models/${encodeURIComponent(modelId)}:generateContent`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: 'Reply with OK' }] }],
        generationConfig: { maxOutputTokens: 4, temperature: 0 },
      }),
      signal: controller.signal,
    });
    const latencyMs = Date.now() - started;
    if (response.ok) {
      return { modelId, inCatalog, liveProbed: true, httpStatus: response.status, ok: true, latencyMs };
    }
    const errText = await response.text().catch(() => '');
    return {
      modelId,
      inCatalog,
      liveProbed: true,
      httpStatus: response.status,
      ok: false,
      latencyMs,
      error: scrubSecret(errText.slice(0, 180) || `HTTP ${response.status}`, apiKey),
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return {
      modelId,
      inCatalog,
      liveProbed: true,
      httpStatus: null,
      ok: false,
      latencyMs: Date.now() - started,
      error: scrubSecret(msg, apiKey),
    };
  } finally {
    clearTimeout(timer);
  }
}

function matchesTierBucket(modelId: string, tier: ModelTier): boolean {
  const lower = modelId.toLowerCase();
  if (tier === 'weak') return lower.includes('flash-lite');
  if (tier === 'workhorse') return lower.includes('flash') && !lower.includes('flash-lite');
  return lower.includes('pro');
}

function buildTierCandidateList(tier: ModelTier, catalogIds: ReadonlySet<string>, override?: string): string[] {
  const ordered: string[] = [];
  const pushUnique = (id: string): void => {
    if (id && !ordered.includes(id)) ordered.push(id);
  };
  if (override?.trim()) pushUnique(override.trim());
  for (const preferred of DEFAULT_TIER_CANDIDATES[tier]) pushUnique(preferred);
  const discovered = [...catalogIds].filter((id) => matchesTierBucket(id, tier)).sort((a, b) => b.localeCompare(a));
  for (const id of discovered) pushUnique(id);
  return ordered;
}

function buildOfflineTierResolution(
  tier: ModelTier,
  candidates: string[],
  configModels: Readonly<Record<string, ModelPricing>>,
  reason: string,
): TierResolution {
  const selected = candidates[0] ?? null;
  return {
    tier,
    requestedCandidates: candidates,
    selectedModel: selected,
    liveVerified: false,
    httpStatus: null,
    pricing: resolveParetoModelPricing(selected ?? '', tier, configModels),
    probes: [],
    reason,
  };
}

function prioritizeCandidates(candidates: readonly string[], catalogIds: ReadonlySet<string>): string[] {
  if (catalogIds.size === 0) return [...candidates];
  return [...candidates.filter((id) => catalogIds.has(id)), ...candidates.filter((id) => !catalogIds.has(id))];
}

async function probeCandidateOrSkip(params: {
  modelId: string;
  primaryCandidate: string | undefined;
  catalogIds: ReadonlySet<string>;
  apiKey: string;
  fetchImpl: typeof fetch;
}): Promise<ModelProbeResult> {
  const { modelId, primaryCandidate, catalogIds, apiKey, fetchImpl } = params;
  const inCatalog = catalogIds.has(modelId);
  if (catalogIds.size > 0 && !inCatalog && modelId !== primaryCandidate) {
    return { modelId, inCatalog: false, liveProbed: false, httpStatus: 404, ok: false, latencyMs: 0, error: 'Not present in /v1beta/models' };
  }
  return probeGeminiGenerateContent(modelId, apiKey, inCatalog, fetchImpl);
}

async function resolveSingleTierLive(params: {
  tier: ModelTier;
  candidates: string[];
  catalogIds: ReadonlySet<string>;
  apiKey: string;
  configModels: Readonly<Record<string, ModelPricing>>;
  fetchImpl: typeof fetch;
}): Promise<TierResolution> {
  const { tier, candidates, catalogIds, apiKey, configModels, fetchImpl } = params;
  const probes: ModelProbeResult[] = [];
  const prioritized = prioritizeCandidates(candidates, catalogIds);

  for (const modelId of prioritized.slice(0, 6)) {
    const probe = await probeCandidateOrSkip({ modelId, primaryCandidate: candidates[0], catalogIds, apiKey, fetchImpl });
    probes.push(probe);
    if (probe.ok) {
      return {
        tier,
        requestedCandidates: candidates,
        selectedModel: modelId,
        liveVerified: true,
        httpStatus: probe.httpStatus,
        pricing: resolveParetoModelPricing(modelId, tier, configModels),
        probes,
        reason: probe.inCatalog ? 'Verified in /v1beta/models and HTTP 200 generateContent' : 'Verified via HTTP 200 generateContent',
      };
    }
  }

  const fallbackModel = candidates[0] ?? null;
  return {
    tier,
    requestedCandidates: candidates,
    selectedModel: fallbackModel,
    liveVerified: false,
    httpStatus: probes[0]?.httpStatus ?? null,
    pricing: resolveParetoModelPricing(fallbackModel ?? '', tier, configModels),
    probes,
    reason: 'No candidate returned HTTP 200 during live probe',
  };
}

function runQuickCommand(command: readonly string[], env: NodeJS.ProcessEnv = process.env): { ok: boolean; output: string } {
  try {
    const res = Bun.spawnSync([...command], { env, stdout: 'pipe', stderr: 'pipe', timeout: 4_000 });
    const text = (res.stdout.toString().trim() || res.stderr.toString().trim()).split(/\r?\n/)[0] ?? '';
    return { ok: res.exitCode === 0, output: text.slice(0, 120) };
  } catch {
    return { ok: false, output: '' };
  }
}

function probeColimaDockerDaemon(params: {
  dockerPath: string;
  env: NodeJS.ProcessEnv;
  homeDir: string;
  checkExists: (targetPath: string) => boolean;
  execQuick: (command: readonly string[], env?: NodeJS.ProcessEnv) => { ok: boolean; output: string };
}): { dockerHost: string; version: string } | null {
  const { dockerPath, env, homeDir, checkExists, execQuick } = params;
  const candidates = [path.join(homeDir, '.colima', 'default', 'docker.sock'), path.join(homeDir, '.colima', 'docker.sock')];
  for (const sockPath of candidates) {
    if (!checkExists(sockPath)) continue;
    const dockerHost = `unix://${sockPath}`;
    const probe = execQuick([dockerPath, 'info', '--format', '{{.ServerVersion}}'], { ...env, DOCKER_HOST: dockerHost });
    if (probe.ok) return { dockerHost, version: probe.output };
  }
  return null;
}

export function probeHarborPreflight(options?: {
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
  existsSyncImpl?: (targetPath: string) => boolean;
  whichImpl?: (binary: string) => string | null;
  runQuickCommandImpl?: (command: readonly string[], env?: NodeJS.ProcessEnv) => { ok: boolean; output: string };
}): HarborPreflightProbeResult {
  const env = options?.env ?? process.env;
  const whichBin = options?.whichImpl ?? ((bin: string) => Bun.which(bin));
  const execQuick = options?.runQuickCommandImpl ?? runQuickCommand;
  const harborAvailable = Boolean(whichBin('harbor'));
  const dockerPath = whichBin('docker');

  if (!dockerPath) {
    return { harborAvailable, dockerAvailable: false, dockerDaemonReady: false, note: 'Docker binary not found in PATH' };
  }

  const defaultInfo = execQuick([dockerPath, 'info', '--format', '{{.ServerVersion}}'], env);
  const explicitHost = env.DOCKER_HOST?.trim() || undefined;
  if (defaultInfo.ok) {
    return {
      harborAvailable,
      dockerAvailable: true,
      dockerDaemonReady: true,
      ...(explicitHost ? { dockerHost: explicitHost } : {}),
      note: `Docker daemon ${defaultInfo.output}`,
    };
  }

  if (!explicitHost) {
    const colima = probeColimaDockerDaemon({
      dockerPath,
      env,
      homeDir: options?.homeDir ?? env.HOME ?? homedir(),
      checkExists: options?.existsSyncImpl ?? existsSync,
      execQuick,
    });
    if (colima) {
      return {
        harborAvailable,
        dockerAvailable: true,
        dockerDaemonReady: true,
        dockerHost: colima.dockerHost,
        note: `Docker daemon ${colima.version} via Colima (${colima.dockerHost})`,
      };
    }
  }

  return { harborAvailable, dockerAvailable: true, dockerDaemonReady: false, note: 'Docker installed, daemon not running' };
}

export function probeLocalBinary(name: string, env: NodeJS.ProcessEnv = process.env): BinaryProbeStatus {
  const resolved = Bun.which(name);
  if (!resolved) {
    return { name, available: false, path: null, version: null, note: 'Not found in PATH' };
  }
  const versionRes = runQuickCommand([resolved, '--version'], env);
  if (name === 'docker') {
    const harborProbe = probeHarborPreflight({ env });
    return {
      name,
      available: true,
      path: resolved,
      version: versionRes.ok ? versionRes.output : null,
      daemonReady: harborProbe.dockerDaemonReady,
      ...(harborProbe.dockerHost ? { dockerHost: harborProbe.dockerHost } : {}),
      note: harborProbe.note,
    };
  }
  return {
    name,
    available: true,
    path: resolved,
    version: versionRes.ok ? versionRes.output : null,
  };
}

function requiredBinariesForHarness(harness: string): string[] {
  if (harness.startsWith('lilka-')) return ['bun'];
  if (harness === 'claude-code') return ['claude'];
  if (harness === 'codex' || harness === 'gemini-cli') return ['bunx'];
  if (harness === 'opencode') return ['opencode'];
  if (harness === 'aider') return ['aider'];
  if (harness === 'goose') return ['goose'];
  if (harness === 'dsh') return ['dsh'];
  return [];
}

function evaluateHarnessReadiness(harnesses: readonly string[], binaries: readonly BinaryProbeStatus[]): HarnessReadiness[] {
  const byName = new Map(binaries.map((item) => [item.name, item]));
  const lilkaCliExists = existsSync(path.resolve('dist-lilka-cli/bin/lilka')) || existsSync(path.resolve('bin/lilka'));
  return harnesses.map((harness) => {
    const requiredBinaries = requiredBinariesForHarness(harness);
    const missingBinaries = requiredBinaries.filter((bin) => !byName.get(bin)?.available);
    const lilkaMissing = harness.startsWith('lilka-') && !lilkaCliExists;
    const ready = missingBinaries.length === 0 && !lilkaMissing;
    let note: string | undefined;
    if (lilkaMissing) note = 'Lilka CLI binary missing (run bun run build:cli-runtime)';
    else if (missingBinaries.length > 0) note = `Missing binary: ${missingBinaries.join(', ')}`;
    return { harness, ready, requiredBinaries, missingBinaries, note };
  });
}

function evaluateStatefulReadiness(descriptor: SuiteDescriptor): { ready: boolean; note?: string } {
  const suitePath = descriptor.suitePath ? path.resolve(descriptor.suitePath) : '';
  if (suitePath && existsSync(suitePath)) return { ready: true };
  return { ready: false, note: `Stateful suite file not found: ${descriptor.suitePath ?? descriptor.id}` };
}

function evaluateHarborReadiness(binaries: readonly BinaryProbeStatus[]): { ready: boolean; note?: string } {
  const byName = new Map(binaries.map((item) => [item.name, item]));
  const docker = byName.get('docker');
  const gaps: string[] = [];
  if (!byName.get('harbor')?.available) gaps.push('harbor CLI missing');
  if (!docker?.available || !docker.daemonReady) gaps.push('Docker daemon unavailable');
  if (!existsSync(path.resolve('test/benchmarks/harbor/run-harbor-suite.ts'))) gaps.push('test/benchmarks/harbor/run-harbor-suite.ts missing');
  return gaps.length === 0 ? { ready: true } : { ready: false, note: gaps.join('; ') };
}

function evaluateSuiteReadiness(descriptor: SuiteDescriptor, binaries: readonly BinaryProbeStatus[]): { ready: boolean; note?: string } {
  return descriptor.runner === 'stateful' ? evaluateStatefulReadiness(descriptor) : evaluateHarborReadiness(binaries);
}

function estimateSingleTaskUsd(inputTokens: number, cacheHitRate: number, outputTokens: number, pricing: ModelPricing): number {
  const cachedInputTokens = Math.round(inputTokens * cacheHitRate);
  return computeEffectiveCostUsd({ inputTokens, cachedInputTokens, outputTokens }, pricing);
}

function evaluateBudgetExceedance(
  budget: ParetoBudgetGuard,
  totalExpectedUsd: number,
  maxCellWorstCaseUsd: number,
): { exceedsMaxUsdTotal: boolean; exceedsMaxUsdPerCell: boolean } {
  return {
    exceedsMaxUsdTotal: budget.maxUsdTotal > 0 && totalExpectedUsd > budget.maxUsdTotal,
    exceedsMaxUsdPerCell: budget.maxUsdPerCell > 0 && maxCellWorstCaseUsd > budget.maxUsdPerCell,
  };
}

export function estimateMatrixCost(params: {
  descriptor: SuiteDescriptor;
  tiers: readonly ModelTier[];
  tierResolutions: Readonly<Record<ModelTier, TierResolution>>;
  harnesses: readonly string[];
  repeats: number;
  budget: ParetoBudgetGuard;
  maxTasks?: number;
}): MatrixCostEstimate {
  const tasksPerCell = params.maxTasks && params.maxTasks > 0 ? params.maxTasks : params.descriptor.defaultTasks;
  const cells: ParetoCellPlan[] = [];

  for (const tier of params.tiers) {
    const resolution = params.tierResolutions[tier];
    const model = resolution.selectedModel ?? DEFAULT_TIER_CANDIDATES[tier][0];
    const expectedTaskUsd = estimateSingleTaskUsd(
      params.descriptor.avgInputTokensPerTask,
      params.descriptor.avgCacheHitRate,
      params.descriptor.avgOutputTokensPerTask,
      resolution.pricing,
    );
    const rawWorstTaskUsd = estimateSingleTaskUsd(
      params.descriptor.worstInputTokensPerTask,
      params.descriptor.worstCacheHitRate,
      params.descriptor.worstOutputTokensPerTask,
      resolution.pricing,
    );
    const worstTaskUsd = params.budget.maxUsdPerTask ? Math.min(rawWorstTaskUsd, params.budget.maxUsdPerTask) : rawWorstTaskUsd;
    const expectedCellUsd = roundUsd(expectedTaskUsd * tasksPerCell);
    const worstCellUsd = roundUsd(worstTaskUsd * tasksPerCell);

    for (const harness of params.harnesses) {
      for (let repeat = 1; repeat <= params.repeats; repeat++) {
        const cellId = buildCellId(tier, model, harness, repeat);
        cells.push({
          cellId,
          safeId: sanitizeCellId(cellId),
          tier,
          model,
          harness,
          repeat,
          estimatedCostUsd: expectedCellUsd,
          worstCaseCostUsd: worstCellUsd,
        });
      }
    }
  }

  const totalExpectedUsd = roundUsd(cells.reduce((acc, cell) => acc + cell.estimatedCostUsd, 0));
  const totalWorstCaseUsd = roundUsd(cells.reduce((acc, cell) => acc + cell.worstCaseCostUsd, 0));
  const maxCellWorstCaseUsd = cells.length > 0 ? Math.max(...cells.map((cell) => cell.worstCaseCostUsd)) : 0;

  return {
    suite: params.descriptor.id,
    tasksPerCell,
    cellCount: cells.length,
    totalExpectedUsd,
    totalWorstCaseUsd,
    maxCellWorstCaseUsd,
    ...evaluateBudgetExceedance(params.budget, totalExpectedUsd, maxCellWorstCaseUsd),
    cells,
  };
}

function loadConfigSafe(configPath?: string): BenchmarkConfig {
  const target = configPath ?? path.resolve('test/benchmarks/config.yaml');
  if (existsSync(target)) return loadBenchmarkConfig(target);
  return {
    version: 1,
    models: {},
    budget: { maxUsdPerTask: 2.5, maxUsdTotal: 150, repeatsK: 3, pilotTasks: 5, defaultTimeoutSec: 900 },
    harnesses: {},
  };
}

export async function runPreflight(options: PreflightOptions): Promise<PreflightReport> {
  const config = loadConfigSafe(options.configPath);
  const descriptor = resolveSuiteDescriptor(options.suite);
  const keyMeta = resolveGeminiApiKeyMeta(options.env, options.envLocalPath);
  const fetchImpl = options.fetchImpl ?? fetch;
  const probeBin = options.probeBinaryImpl ?? probeLocalBinary;

  let catalogModels: GeminiCatalogModel[] = [];
  let catalogError: string | undefined;
  if (!options.skipLiveProbe && keyMeta.apiKey) {
    const catalog = await fetchGeminiModelCatalog(keyMeta.apiKey, fetchImpl);
    catalogModels = catalog.models;
    catalogError = catalog.error;
  }
  const catalogIds = new Set(catalogModels.map((model) => model.id));

  const tierEntries = await Promise.all(
    MODEL_TIERS.map(async (tier): Promise<[ModelTier, TierResolution]> => {
      const candidates = buildTierCandidateList(tier, catalogIds, options.modelOverrides?.[tier]);
      if (options.skipLiveProbe) {
        return [tier, buildOfflineTierResolution(tier, candidates, config.models, 'Live probe skipped (--skip-live-probe)')];
      }
      if (!keyMeta.apiKey) {
        return [tier, buildOfflineTierResolution(tier, candidates, config.models, 'GEMINI_API_KEY not found in env or test/benchmarks/.env.local')];
      }
      if (!options.tiers.includes(tier)) {
        const picked = candidates.find((id) => catalogIds.has(id)) ?? candidates[0] ?? null;
        const ordered = picked ? [picked, ...candidates.filter((id) => id !== picked)] : candidates;
        return [tier, buildOfflineTierResolution(tier, ordered, config.models, 'Tier not requested in active matrix')];
      }
      const resolved = await resolveSingleTierLive({
        tier,
        candidates,
        catalogIds,
        apiKey: keyMeta.apiKey,
        configModels: config.models,
        fetchImpl,
      });
      return [tier, resolved];
    }),
  );

  const tierMap = Object.fromEntries(tierEntries) as Record<ModelTier, TierResolution>;
  const binaries = LOCAL_BINARIES.map((bin) => probeBin(bin));
  const harnesses = evaluateHarnessReadiness(options.harnesses, binaries);
  const suiteCheck = evaluateSuiteReadiness(descriptor, binaries);
  const costEstimate = estimateMatrixCost({
    descriptor,
    tiers: options.tiers,
    tierResolutions: tierMap,
    harnesses: options.harnesses,
    repeats: options.repeats,
    budget: options.budget,
    maxTasks: options.maxTasks,
  });

  const sortedIds = [...catalogIds].sort();
  return {
    checkedAt: new Date().toISOString(),
    apiKeyPresent: Boolean(keyMeta.apiKey),
    apiKeySource: keyMeta.source,
    catalogCount: catalogModels.length,
    catalogFlashLiteModels: sortedIds.filter((id) => matchesTierBucket(id, 'weak')),
    catalogFlashModels: sortedIds.filter((id) => matchesTierBucket(id, 'workhorse')),
    catalogProModels: sortedIds.filter((id) => matchesTierBucket(id, 'frontier')),
    catalogError,
    tiers: tierMap,
    binaries,
    harnesses,
    suiteReady: suiteCheck.ready,
    suiteReadinessNote: suiteCheck.note,
    costEstimate,
  };
}
