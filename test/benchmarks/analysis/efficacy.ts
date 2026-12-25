import path from 'node:path';
import { groupByKey, round } from './math';
import type { CrossTaskReuseSummary, NormalizedRunRecord, ReworkTransition, SelfAuthoringArtifactRef } from './types';

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asOptionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function resolveExplicitBoolean(obj: Record<string, unknown>, keys: readonly string[]): boolean | undefined {
  for (const key of keys) {
    if (typeof obj[key] === 'boolean') return obj[key];
  }
  return undefined;
}

function resolveHiddenCountsVerdict(passed: number | undefined, failed: number | undefined, total: number | undefined): boolean | undefined {
  if (passed === undefined) return undefined;
  const resolvedTotal = total ?? (failed !== undefined ? passed + failed : undefined);
  if (resolvedTotal === undefined || resolvedTotal <= 0) return undefined;
  return passed === resolvedTotal && (failed ?? 0) === 0;
}

function resolveViolationTaggedLocalVerdict(
  obj: Record<string, unknown>,
  taskId: string,
  hiddenPassed: number | undefined,
  hiddenFailed: number | undefined,
  hiddenTotal: number | undefined,
): boolean | undefined {
  const violations = asStringArray(obj.invariantViolations ?? obj.invariant_violations);
  if (violations.length === 0 || !taskId) return undefined;
  const hiddenFailurePrefix = 'hidden_tests_failed:';
  const hiddenFailureTags = violations.filter((item) => item.startsWith(hiddenFailurePrefix));
  if (hiddenFailureTags.includes(`${hiddenFailurePrefix}${taskId}`)) return false;
  if (hiddenFailureTags.length > 0 && (hiddenPassed !== undefined || hiddenFailed !== undefined || hiddenTotal !== undefined)) {
    return true;
  }
  return undefined;
}

/**
 * Infers task-local pass status without masking per-task functionality behind
 * cumulative earlier-task failures:
 * 1. Explicit `taskLocalPassed` / `task_local_passed` / `localPassed` / `local_passed`
 * 2. Explicit local hidden test counts (`localHiddenTestsPassed` & `localHiddenTestsFailed`/`Total`)
 * 3. Per-task `hidden_tests_failed:<taskId>` tags in `invariantViolations`
 * 4. Cumulative hidden test counts (`hiddenTestsPassed === hiddenTestsTotal`)
 */
export function inferTaskLocalPassed(obj: Record<string, unknown>, taskId: string): boolean | undefined {
  const explicit = resolveExplicitBoolean(obj, ['taskLocalPassed', 'task_local_passed', 'localPassed', 'local_passed']);
  if (explicit !== undefined) return explicit;

  const localVerdict = resolveHiddenCountsVerdict(
    asOptionalNumber(obj.localHiddenTestsPassed ?? obj.local_hidden_tests_passed),
    asOptionalNumber(obj.localHiddenTestsFailed ?? obj.local_hidden_tests_failed),
    asOptionalNumber(obj.localHiddenTestsTotal ?? obj.local_hidden_tests_total),
  );
  if (localVerdict !== undefined) return localVerdict;

  const hiddenPassed = asOptionalNumber(obj.hiddenTestsPassed ?? obj.hidden_tests_passed);
  const hiddenFailed = asOptionalNumber(obj.hiddenTestsFailed ?? obj.hidden_tests_failed);
  const hiddenTotal = asOptionalNumber(obj.hiddenTestsTotal ?? obj.hidden_tests_total);

  const taggedVerdict = resolveViolationTaggedLocalVerdict(obj, taskId, hiddenPassed, hiddenFailed, hiddenTotal);
  if (taggedVerdict !== undefined) return taggedVerdict;

  return resolveHiddenCountsVerdict(hiddenPassed, hiddenFailed, hiddenTotal);
}

const APPROVED_VERDICTS = new Set(['approved', 'pass', 'passed', 'resolved', 'completed']);

function isPassingReworkTransition(transition: ReworkTransition): boolean {
  if (typeof transition.passed === 'boolean') return transition.passed;
  return APPROVED_VERDICTS.has(transition.to.trim().toLowerCase());
}

function parseSingleReworkTransition(item: unknown): ReworkTransition | null {
  const rec = asRecord(item);
  const to = typeof rec.to === 'string' ? rec.to : typeof rec.verdict === 'string' ? rec.verdict : undefined;
  const passed = typeof rec.passed === 'boolean' ? rec.passed : undefined;
  if (!to && passed === undefined) return null;
  return {
    from: typeof rec.from === 'string' ? rec.from : undefined,
    to: to ?? (passed ? 'approved' : 'changes_requested'),
    passed,
  };
}

function parseReworkTransitionArray(raw: unknown): ReworkTransition[] {
  if (!Array.isArray(raw)) return [];
  const parsed: ReworkTransition[] = [];
  for (const item of raw) {
    const entry = parseSingleReworkTransition(item);
    if (entry) parsed.push(entry);
  }
  return parsed;
}

export function extractReworkTransitions(sources: ReadonlyArray<Record<string, unknown>>): ReworkTransition[] | undefined {
  for (const source of sources) {
    const raw = source.reworkTransitions ?? source.rework_transitions ?? source.reworkVerdicts ?? source.rework_verdicts;
    const parsed = parseReworkTransitionArray(raw);
    if (parsed.length > 0) return parsed;
  }
  return undefined;
}

export function extractReworkConvertedCount(sources: ReadonlyArray<Record<string, unknown>>): number | undefined {
  for (const source of sources) {
    const val = asOptionalNumber(source.reworkConvertedCount ?? source.rework_converted_count ?? source.reworkResolvedCount ?? source.rework_resolved_count);
    if (val !== undefined && val >= 0) return val;
  }
  return undefined;
}

export interface ReworkEfficacySummary {
  reworkCyclesEvaluated: number;
  reworkConvertedCount: number;
  reworkEfficacyRate: number | null;
}

export function summarizeReworkEfficacy(records: readonly NormalizedRunRecord[]): ReworkEfficacySummary {
  let evaluated = 0;
  let converted = 0;

  for (const rec of records) {
    if (rec.reworkTransitions && rec.reworkTransitions.length > 0) {
      evaluated += rec.reworkTransitions.length;
      converted += rec.reworkTransitions.filter(isPassingReworkTransition).length;
      continue;
    }

    const reworkCount = rec.reworkCount ?? 0;
    if (reworkCount <= 0) continue;

    if (typeof rec.reworkConvertedCount === 'number' && Number.isFinite(rec.reworkConvertedCount)) {
      evaluated += reworkCount;
      converted += Math.min(reworkCount, Math.max(0, rec.reworkConvertedCount));
      continue;
    }

    evaluated += 1;
    if (rec.passed) converted += 1;
  }

  return {
    reworkCyclesEvaluated: evaluated,
    reworkConvertedCount: converted,
    reworkEfficacyRate: evaluated > 0 ? round(converted / evaluated, 6) : null,
  };
}

function parseCreatedArtifactRef(item: unknown): SelfAuthoringArtifactRef | null {
  if (typeof item === 'string') {
    const trimmed = item.trim();
    return trimmed ? { kind: 'artifact', path: trimmed } : null;
  }
  const rec = asRecord(item);
  const rawPath = typeof rec.path === 'string' ? rec.path : typeof rec.name === 'string' ? rec.name : '';
  const artifactPath = rawPath.trim();
  if (!artifactPath) return null;
  return {
    kind: typeof rec.kind === 'string' ? rec.kind.trim() : 'artifact',
    path: artifactPath,
    name: typeof rec.name === 'string' ? rec.name.trim() : undefined,
  };
}

export function extractSelfAuthoringDetails(selfAuthoringRaw: unknown): {
  created: number;
  modified: number;
  invoked: number;
  createdArtifacts: SelfAuthoringArtifactRef[];
  invokedArtifacts: string[];
  triggeredHooks: string[];
} {
  const sa = asRecord(selfAuthoringRaw);
  const createdRaw = Array.isArray(sa.created) ? sa.created : [];
  const createdArtifacts = createdRaw.map(parseCreatedArtifactRef).filter((ref): ref is SelfAuthoringArtifactRef => ref !== null);
  const modified = Array.isArray(sa.modified) ? sa.modified.length : 0;
  const invokedArtifacts = [...new Set(asStringArray(sa.invokedCreatedTools ?? sa.invoked_created_tools))];
  const triggeredHooks = [...new Set(asStringArray(sa.triggeredCreatedHooks ?? sa.triggered_created_hooks))];

  return {
    created: createdRaw.length,
    modified,
    invoked: invokedArtifacts.length + triggeredHooks.length,
    createdArtifacts,
    invokedArtifacts,
    triggeredHooks,
  };
}

interface TrackedArtifact {
  displayPath: string;
  kind: string;
  createdAtTaskIndex: number;
  aliases: Set<string>;
  reusedInSubsequentTask: boolean;
}

function normalizeToken(raw: string): string {
  return raw.trim().replaceAll('\\', '/').toLowerCase();
}

function buildArtifactAliases(ref: SelfAuthoringArtifactRef): Set<string> {
  const aliases = new Set<string>();
  const normalizedPath = normalizeToken(ref.path);
  if (normalizedPath) aliases.add(normalizedPath);

  const base = path.posix.basename(normalizedPath);
  if (base) {
    aliases.add(base);
    const stem = base.replace(/\.[^.]+$/, '');
    if (stem) aliases.add(stem);
  }

  if (ref.name) {
    const normalizedName = normalizeToken(ref.name);
    if (normalizedName) aliases.add(normalizedName);
  }

  for (const prefix of ['db:line/', 'db:agent/', 'line:', 'tool:', 'hook:']) {
    if (normalizedPath.startsWith(prefix)) {
      const suffix = normalizedPath.slice(prefix.length);
      if (suffix) aliases.add(suffix);
    }
  }

  return aliases;
}

function collectInvocationTokens(rec: NormalizedRunRecord): string[] {
  const raw = [...(rec.invokedArtifacts ?? []), ...(rec.triggeredHooks ?? [])];
  const tokens: string[] = [];
  for (const item of raw) {
    const normalized = normalizeToken(item);
    if (!normalized) continue;
    tokens.push(normalized);
    const base = path.posix.basename(normalized);
    if (base && base !== normalized) tokens.push(base);
    const stem = base.replace(/\.[^.]+$/, '');
    if (stem && stem !== base) tokens.push(stem);
  }
  return [...new Set(tokens)];
}

function registerTaskArtifacts(tracked: TrackedArtifact[], rec: NormalizedRunRecord, taskIndex: number, invocationTokens: readonly string[]): void {
  const newLines: TrackedArtifact[] = [];
  for (const ref of rec.createdArtifacts ?? []) {
    const entry: TrackedArtifact = {
      displayPath: ref.path,
      kind: ref.kind.toLowerCase(),
      createdAtTaskIndex: taskIndex,
      aliases: buildArtifactAliases(ref),
      reusedInSubsequentTask: false,
    };
    tracked.push(entry);
    if (entry.kind === 'line') newLines.push(entry);
  }

  if (newLines.length === 0) return;
  for (const token of invocationTokens) {
    if (!token.startsWith('line:')) continue;
    const alreadyOwned = tracked.some((item) => item.createdAtTaskIndex < taskIndex && item.aliases.has(token));
    if (alreadyOwned) continue;
    for (const lineArtifact of newLines) {
      lineArtifact.aliases.add(token);
    }
  }
}

function markCoCreatedLineAgents(tracked: TrackedArtifact[], reusedLineTaskIndices: ReadonlySet<number>): void {
  if (reusedLineTaskIndices.size === 0) return;
  for (const artifact of tracked) {
    if (artifact.kind === 'agent' && reusedLineTaskIndices.has(artifact.createdAtTaskIndex)) {
      artifact.reusedInSubsequentTask = true;
    }
  }
}

function artifactMatchesTokens(artifact: TrackedArtifact, tokenSet: ReadonlySet<string>): boolean {
  for (const alias of artifact.aliases) {
    if (tokenSet.has(alias)) return true;
  }
  return false;
}

function markSubsequentReuses(tracked: TrackedArtifact[], taskIndex: number, invocationTokens: readonly string[]): void {
  if (invocationTokens.length === 0) return;
  const tokenSet = new Set(invocationTokens);
  const reusedLineTaskIndices = new Set<number>();

  for (const artifact of tracked) {
    if (artifact.createdAtTaskIndex >= taskIndex || !artifactMatchesTokens(artifact, tokenSet)) continue;
    artifact.reusedInSubsequentTask = true;
    if (artifact.kind === 'line') reusedLineTaskIndices.add(artifact.createdAtTaskIndex);
  }

  markCoCreatedLineAgents(tracked, reusedLineTaskIndices);
}

function evaluateSequentialChain(chain: readonly NormalizedRunRecord[]): {
  eligible: number;
  reused: number;
  disposable: string[];
  reusedNames: string[];
} {
  const indexed = chain.filter((rec): rec is NormalizedRunRecord & { taskIndex: number } => typeof rec.taskIndex === 'number');
  if (indexed.length < 2) return { eligible: 0, reused: 0, disposable: [], reusedNames: [] };

  const ordered = [...indexed].sort((a, b) => a.taskIndex - b.taskIndex);
  const maxTaskIndex = ordered[ordered.length - 1].taskIndex;
  const tracked: TrackedArtifact[] = [];

  for (const rec of ordered) {
    const tokens = collectInvocationTokens(rec);
    markSubsequentReuses(tracked, rec.taskIndex, tokens);
    registerTaskArtifacts(tracked, rec, rec.taskIndex, tokens);
  }

  const eligibleItems = tracked.filter((item) => item.createdAtTaskIndex < maxTaskIndex);
  const reusedItems = eligibleItems.filter((item) => item.reusedInSubsequentTask);
  const disposableItems = eligibleItems.filter((item) => !item.reusedInSubsequentTask);

  return {
    eligible: eligibleItems.length,
    reused: reusedItems.length,
    disposable: disposableItems.map((item) => item.displayPath),
    reusedNames: reusedItems.map((item) => item.displayPath),
  };
}

/**
 * Computes Cross-Task Reuse Rate across sequential tasks t = 1..N:
 * fraction of artifacts created in task t (with at least one subsequent task t' > t)
 * that are actually invoked in a later task t' > t.
 */
export function computeCrossTaskReuse(records: readonly NormalizedRunRecord[]): CrossTaskReuseSummary {
  const byChain = groupByKey(records, (rec) => `${rec.dataset ?? ''}::${rec.repeatIndex ?? 0}`);
  let eligibleArtifactsCreated = 0;
  let reusedAcrossTasks = 0;
  const disposableArtifacts: string[] = [];
  const reusedArtifacts: string[] = [];

  for (const chain of byChain.values()) {
    const result = evaluateSequentialChain(chain);
    eligibleArtifactsCreated += result.eligible;
    reusedAcrossTasks += result.reused;
    disposableArtifacts.push(...result.disposable);
    reusedArtifacts.push(...result.reusedNames);
  }

  return {
    eligibleArtifactsCreated,
    reusedAcrossTasks,
    crossTaskReuseRate: eligibleArtifactsCreated > 0 ? round(reusedAcrossTasks / eligibleArtifactsCreated, 6) : null,
    disposableArtifacts: [...new Set(disposableArtifacts)],
    reusedArtifacts: [...new Set(reusedArtifacts)],
  };
}
