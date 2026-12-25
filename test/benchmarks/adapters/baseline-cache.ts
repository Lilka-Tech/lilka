import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const DEFAULT_BASELINES_ROOT = path.resolve('test/benchmarks/baselines');
export const LILKA_META_HARNESS = 'lilka-meta';

export interface BaselineCacheEntry<TRun = unknown> {
  schemaVersion: 1;
  suiteId: string;
  model: string;
  harness: string;
  recordedAt: string;
  source?: string;
  taskCount: number;
  runs: TRun[];
}

export interface BaselineLookupParams {
  suiteId: string;
  model: string;
  harness: string;
  minTasks: number;
  repeatsK?: number;
  taskIds?: readonly string[];
  useBaselines?: boolean;
  forceRerun?: boolean;
  baselinesDir?: string;
}

export interface BaselineSaveParams<TRun> {
  suiteId: string;
  model: string;
  harness: string;
  runs: readonly TRun[];
  source?: string;
  recordedAt?: string;
  baselinesDir?: string;
}

function sanitizePathSegment(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9._@-]/g, '-')
    .replace(/^\.+/, '');
  if (!cleaned) {
    throw new Error(`Invalid baseline cache path segment: "${raw}"`);
  }
  return cleaned;
}

export function normalizeBaselineModel(model: string): string {
  const trimmed = model.trim();
  const slashIdx = trimmed.indexOf('/');
  const bare = slashIdx >= 0 ? trimmed.slice(slashIdx + 1) : trimmed;
  return sanitizePathSegment(bare);
}

export function isCacheableHarness(harness: string): boolean {
  const normalized = harness.trim().toLowerCase();
  if (!normalized) return false;
  return normalized !== LILKA_META_HARNESS && !normalized.startsWith('lilka-');
}

export function resolveBaselinePath(suiteId: string, model: string, harness: string, baselinesDir = DEFAULT_BASELINES_ROOT): string {
  const safeSuite = sanitizePathSegment(suiteId);
  const safeModel = normalizeBaselineModel(model);
  const safeHarness = sanitizePathSegment(harness);
  return path.join(path.resolve(baselinesDir), safeSuite, safeModel, `${safeHarness}.json`);
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function readBaselineEntry<TRun>(filePath: string): BaselineCacheEntry<TRun> | null {
  if (!existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as Partial<BaselineCacheEntry<TRun>>;
    if (!parsed || !Array.isArray(parsed.runs)) return null;
    const source = asString(parsed.source);
    return {
      schemaVersion: 1,
      suiteId: asString(parsed.suiteId),
      model: asString(parsed.model),
      harness: asString(parsed.harness),
      recordedAt: asString(parsed.recordedAt),
      ...(source ? { source } : {}),
      taskCount: parsed.runs.length,
      runs: parsed.runs,
    };
  } catch {
    return null;
  }
}

function extractRunTaskId(run: unknown): string | null {
  if (!run || typeof run !== 'object') return null;
  const rec = run as Record<string, unknown>;
  if (typeof rec.taskId === 'string' && rec.taskId.length > 0) return rec.taskId;
  if (typeof rec.task_id === 'string' && rec.task_id.length > 0) return rec.task_id;
  return null;
}

function selectRunsForTaskIds<TRun>(runs: readonly TRun[], taskIds: readonly string[], repeatsK: number): TRun[] | null {
  const byTask = new Map<string, TRun[]>();
  for (const run of runs) {
    const id = extractRunTaskId(run);
    if (!id) continue;
    const bucket = byTask.get(id) ?? [];
    bucket.push(run);
    byTask.set(id, bucket);
  }

  const selected: TRun[] = [];
  for (const taskId of taskIds) {
    const bucket = byTask.get(taskId);
    if (!bucket || bucket.length < repeatsK) return null;
    selected.push(...bucket.slice(0, repeatsK));
  }
  return selected;
}

function selectCachedRuns<TRun>(runs: readonly TRun[], minTasks: number, repeatsK: number, taskIds?: readonly string[]): TRun[] | null {
  if (taskIds && taskIds.length > 0) {
    return selectRunsForTaskIds(runs, taskIds, repeatsK);
  }
  const requiredRuns = Math.max(1, minTasks) * repeatsK;
  if (runs.length < requiredRuns) return null;
  return runs.slice(0, requiredRuns);
}

export function loadBaselineRuns<TRun = unknown>(params: BaselineLookupParams): BaselineCacheEntry<TRun> | null {
  if (params.useBaselines === false || params.forceRerun === true) return null;
  if (!isCacheableHarness(params.harness)) return null;

  const filePath = resolveBaselinePath(params.suiteId, params.model, params.harness, params.baselinesDir);
  const entry = readBaselineEntry<TRun>(filePath);
  if (!entry) return null;

  const repeatsK = Math.max(1, params.repeatsK ?? 1);
  const selected = selectCachedRuns(entry.runs, params.minTasks, repeatsK, params.taskIds);
  if (!selected) return null;

  return {
    ...entry,
    taskCount: selected.length,
    runs: selected,
  };
}

const UNCACHEABLE_ERROR_RE =
  /\b(http\s*429|code["']?:\s*429|quota\s*exceeded|rate\s*limit|resource_exhausted|provider\.quota|exceeded\s+retry\s+limit|invalid\s+api\s+key|unauthorized|http\s*401|http\s*403)\b/i;

function readNumericField(rec: Record<string, unknown>, keys: readonly string[]): number | undefined {
  for (const key of keys) {
    if (typeof rec[key] === 'number') return rec[key] as number;
  }
  return undefined;
}

function isZeroTokenCrashRun(rec: Record<string, unknown>): boolean {
  if (rec.passed === true) return false;
  const inTok = readNumericField(rec, ['inputTokens', 'n_input_tokens']);
  const outTok = readNumericField(rec, ['outputTokens', 'n_output_tokens']);
  const exitCode = typeof rec.agentExitCode === 'number' ? rec.agentExitCode : undefined;
  return inTok === 0 && outTok === 0 && exitCode !== 0;
}

function hasUncacheableRunError(rec: Record<string, unknown>): boolean {
  return typeof rec.error === 'string' && UNCACHEABLE_ERROR_RE.test(rec.error);
}

function isHealthyCacheableBatch<TRun>(runs: readonly TRun[]): boolean {
  if (runs.length === 0) return false;
  const records = runs.filter((run): run is TRun & Record<string, unknown> => Boolean(run) && typeof run === 'object');
  if (records.some(hasUncacheableRunError)) return false;
  return records.filter(isZeroTokenCrashRun).length < runs.length;
}

export function saveBaselineRuns<TRun>(params: BaselineSaveParams<TRun>): string | null {
  if (!isCacheableHarness(params.harness) || !isHealthyCacheableBatch(params.runs)) return null;

  const filePath = resolveBaselinePath(params.suiteId, params.model, params.harness, params.baselinesDir);
  mkdirSync(path.dirname(filePath), { recursive: true });

  const entry: BaselineCacheEntry<TRun> = {
    schemaVersion: 1,
    suiteId: sanitizePathSegment(params.suiteId),
    model: normalizeBaselineModel(params.model),
    harness: sanitizePathSegment(params.harness),
    recordedAt: params.recordedAt ?? new Date().toISOString(),
    ...(params.source ? { source: params.source } : {}),
    taskCount: params.runs.length,
    runs: [...params.runs],
  };

  writeFileSync(filePath, `${JSON.stringify(entry, null, 2)}\n`, 'utf8');
  return filePath;
}

export function formatCacheHitLog(params: { harness: string; suiteId: string; model: string; runs: number }): string {
  const model = normalizeBaselineModel(params.model);
  return `[bench] cache-hit harness=${params.harness} suite=${params.suiteId} model=${model} runs=${params.runs}`;
}
