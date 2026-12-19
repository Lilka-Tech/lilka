import { createHash } from 'node:crypto';
import path from 'node:path';
import { Injectable } from '@nestjs/common';
import { isHomeProjectPath } from '@/server/shared/helpers/git-workspace.helper';
import { PathHelper } from '@/server/shared/helpers/path.helper';

export type MatchableProjectSubproject = {
  path: string;
  name?: string;
};

export type MatchableWorkspaceMember = {
  repositoryPath?: string;
  worktreePath?: string;
};

export type MatchableLilkaProject = {
  id: string;
  name: string;
  localFolderPath?: string | null;
  subprojects?: MatchableProjectSubproject[] | null;
  workspaceSelection?: { members?: MatchableWorkspaceMember[] | null } | null;
};

export type ProjectRootEntry = {
  projectId: string;
  projectName: string;
  normalizedRoot: string;
  isHome: boolean;
  exactOnly: boolean;
};

export type ProjectPathIndex = {
  entries: ProjectRootEntry[];
  byId: Map<string, { id: string; name: string; isHome: boolean; localFolderPath: string | null }>;
  byWorkspaceTmpDigest: Map<string, { projectId: string; projectName: string; isHome: boolean }>;
};

export type MatchedProjectResult = {
  projectId: string | null;
  projectName: string;
  kind: 'lilka' | 'external' | 'unassigned';
  isHome: boolean;
};

export type DedupLilkaCall = {
  id: string;
  providerKind: string | null;
  acpSessionId: string | null;
  cwd: string | null;
  projectId: string | null;
  projectName: string;
  occurredAtMs: number;
  startedAtMs?: number;
  completedAtMs?: number;
  rawModel: string;
  hasGenericModel?: boolean;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  cacheWrite1hTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  providerCredits?: number;
  hasExactTokens: boolean;
  enrichedFromExternal?: boolean;
  enrichedFromSource?: string | null;
  reasoningIncludedInOutput?: boolean;
};

export type DedupExternalEvent = {
  id: string;
  source: string;
  sessionId: string | null;
  cwd: string | null;
  occurredAtMs: number;
  rawModel: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  cacheWrite1hTokens: number;
  reasoningTokens: number;
  reasoningIncludedInOutput: boolean;
  totalTokens: number;
  providerCredits?: number | null;
  tokenAccuracy: 'exact' | 'estimated';
};

export type DeduplicateAndEnrichResult<TLilka extends DedupLilkaCall, TExternal extends DedupExternalEvent> = {
  lilkaCalls: TLilka[];
  externalEvents: TExternal[];
  deduplicatedCount: number;
  enrichedCount: number;
};

type RootRegistrarState = {
  entries: ProjectRootEntry[];
  byWorkspaceTmpDigest: Map<string, { projectId: string; projectName: string; isHome: boolean }>;
  seen: Set<string>;
  normalize: (rawPath: string) => string;
};

type ModelEventGroup<TExternal extends DedupExternalEvent> = {
  modelLabel: string;
  events: TExternal[];
};

const WORKSPACE_TMP_MARKER = '/lilka-workspace-tmp/';
const ACP_SESSION_PRE_GRACE_MS = 5_000;
const ACP_SESSION_POST_GRACE_MS = 60_000;
const ACP_MATCH_MAX_DISTANCE_MS = 15 * 60 * 1000;

function computeWorkspaceDigest(normalizedPath: string): string {
  return createHash('sha256').update(normalizedPath).digest('hex').slice(0, 16);
}

export function isGenericAcpModelName(rawModel: string): boolean {
  const lower = rawModel.trim().toLowerCase();
  return !lower || lower === 'acp' || lower === 'unknown' || lower === '—' || lower === 'default';
}

function shouldOverwriteRawModel(call: DedupLilkaCall): boolean {
  return Boolean(call.hasGenericModel) || isGenericAcpModelName(call.rawModel);
}

function normalizeSessionKey(sessionId: string | null | undefined): string | null {
  const trimmed = sessionId?.trim().toLowerCase();
  return trimmed || null;
}

function resolveCallWindow(call: DedupLilkaCall): { startMs: number; endMs: number } {
  const startMs = call.startedAtMs ?? call.occurredAtMs;
  const endMs = Math.max(startMs, call.completedAtMs ?? call.occurredAtMs);
  return { startMs, endMs };
}

function callIntervalDistanceMs(call: DedupLilkaCall, targetMs: number): number {
  const { startMs, endMs } = resolveCallWindow(call);
  if (targetMs < startMs) return startMs - targetMs;
  if (targetMs > endMs) return targetMs - endMs;
  return 0;
}

function isWithinCallGraceWindow(call: DedupLilkaCall, targetMs: number): boolean {
  const { startMs, endMs } = resolveCallWindow(call);
  return targetMs >= startMs - ACP_SESSION_PRE_GRACE_MS && targetMs <= endMs + ACP_SESSION_POST_GRACE_MS;
}

function pickClosestCall<TLilka extends DedupLilkaCall>(candidates: readonly TLilka[], targetMs: number): TLilka {
  let best = candidates[0];
  let bestInterval = callIntervalDistanceMs(best, targetMs);
  let bestPoint = Math.abs(best.occurredAtMs - targetMs);

  for (let index = 1; index < candidates.length; index += 1) {
    const candidate = candidates[index];
    const intervalDist = callIntervalDistanceMs(candidate, targetMs);
    const pointDist = Math.abs(candidate.occurredAtMs - targetMs);
    if (intervalDist < bestInterval || (intervalDist === bestInterval && pointDist < bestPoint)) {
      best = candidate;
      bestInterval = intervalDist;
      bestPoint = pointDist;
    }
  }
  return best;
}

function registerRootCandidate(
  state: RootRegistrarState,
  project: MatchableLilkaProject,
  rawRoot: string | null | undefined,
  isHome: boolean,
  exactOnly: boolean,
): void {
  if (!rawRoot?.trim()) return;
  const normalizedRoot = state.normalize(rawRoot);
  if (!normalizedRoot) return;
  const key = `${project.id}:${normalizedRoot}:${exactOnly ? 'exact' : 'prefix'}`;
  if (state.seen.has(key)) return;
  state.seen.add(key);

  state.entries.push({ projectId: project.id, projectName: project.name, normalizedRoot, isHome, exactOnly });

  const digest = computeWorkspaceDigest(normalizedRoot);
  if (!state.byWorkspaceTmpDigest.has(digest)) {
    state.byWorkspaceTmpDigest.set(digest, { projectId: project.id, projectName: project.name, isHome });
  }
}

function registerProjectSubprojects(state: RootRegistrarState, project: MatchableLilkaProject, localPath: string | null): void {
  if (!Array.isArray(project.subprojects)) return;
  for (const subproject of project.subprojects) {
    const subPath = subproject?.path?.trim();
    if (!subPath) continue;
    const isDirect = path.isAbsolute(subPath) || subPath.startsWith('~') || !localPath;
    const resolvedSubPath = isDirect ? subPath : path.join(localPath, subPath);
    registerRootCandidate(state, project, resolvedSubPath, false, false);
  }
}

function registerProjectWorkspaceMembers(state: RootRegistrarState, project: MatchableLilkaProject): void {
  const members = project.workspaceSelection?.members;
  if (!Array.isArray(members)) return;
  for (const member of members) {
    registerRootCandidate(state, project, member?.worktreePath, false, false);
    registerRootCandidate(state, project, member?.repositoryPath, false, false);
  }
}

function findBestPathEntry(normalizedCwd: string, entries: readonly ProjectRootEntry[]): ProjectRootEntry | null {
  let bestMatch: ProjectRootEntry | null = null;
  for (const entry of entries) {
    const isExact = normalizedCwd === entry.normalizedRoot;
    const isNested = !entry.exactOnly && normalizedCwd.startsWith(`${entry.normalizedRoot}/`);
    if (!isExact && !isNested) continue;
    if (!bestMatch || entry.normalizedRoot.length > bestMatch.normalizedRoot.length) {
      bestMatch = entry;
    }
  }
  return bestMatch;
}

function matchNormalizedPath(normalizedCwd: string, entries: readonly ProjectRootEntry[], fallbackProjectName?: string | null): MatchedProjectResult {
  const bestMatch = findBestPathEntry(normalizedCwd, entries);
  if (bestMatch) {
    return { projectId: bestMatch.projectId, projectName: bestMatch.projectName, kind: 'lilka', isHome: bestMatch.isHome };
  }
  const folderLabel = path.posix.basename(normalizedCwd) || normalizedCwd;
  return { projectId: `external:${normalizedCwd}`, projectName: fallbackProjectName?.trim() || folderLabel, kind: 'external', isHome: false };
}

function matchFallbackProjectName(fallbackProjectName?: string | null): MatchedProjectResult {
  const cleanFallback = fallbackProjectName?.trim();
  if (cleanFallback) {
    return { projectId: `external:name:${cleanFallback.toLowerCase()}`, projectName: cleanFallback, kind: 'external', isHome: false };
  }
  return { projectId: null, projectName: 'Unassigned', kind: 'unassigned', isHome: false };
}

function safeCredits(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

function hasUsableEnrichmentPayload(ext: DedupExternalEvent): boolean {
  if (ext.tokenAccuracy === 'exact') return true;
  return ext.totalTokens > 0 || ext.inputTokens > 0 || ext.outputTokens > 0 || safeCredits(ext.providerCredits) > 0;
}

function groupEventsByModel<TExternal extends DedupExternalEvent>(events: readonly TExternal[]): ModelEventGroup<TExternal>[] {
  const groups = new Map<string, ModelEventGroup<TExternal>>();
  for (const ext of events) {
    const modelLabel = ext.rawModel.trim();
    const key = modelLabel.toLowerCase() || '__default__';
    const existing = groups.get(key);
    if (existing) existing.events.push(ext);
    else groups.set(key, { modelLabel, events: [ext] });
  }
  return [...groups.values()];
}

function sumEventGroupMetrics<TExternal extends DedupExternalEvent>(events: readonly TExternal[]) {
  let inputTokens = 0;
  let outputTokens = 0;
  let cacheReadTokens = 0;
  let cacheWriteTokens = 0;
  let cacheWrite1hTokens = 0;
  let reasoningTokens = 0;
  let totalTokens = 0;
  let providerCredits = 0;
  let enrichedFromSource: string | null = null;
  let reasoningIncludedInOutput = true;
  let allExact = true;

  for (const ext of events) {
    inputTokens += ext.inputTokens;
    outputTokens += ext.outputTokens;
    cacheReadTokens += ext.cacheReadTokens;
    cacheWriteTokens += ext.cacheWriteTokens;
    cacheWrite1hTokens += ext.cacheWrite1hTokens;
    reasoningTokens += ext.reasoningTokens;
    totalTokens += ext.totalTokens;
    providerCredits += safeCredits(ext.providerCredits);
    if (!enrichedFromSource && ext.source) enrichedFromSource = ext.source;
    if (!ext.reasoningIncludedInOutput) reasoningIncludedInOutput = false;
    if (ext.tokenAccuracy !== 'exact') allExact = false;
  }

  return {
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    cacheWrite1hTokens,
    reasoningTokens,
    totalTokens,
    providerCredits,
    enrichedFromSource,
    reasoningIncludedInOutput,
    allExact,
  };
}

function enrichExactCallMetadata<TLilka extends DedupLilkaCall, TExternal extends DedupExternalEvent>(
  call: TLilka,
  matchedEvents: readonly TExternal[],
): TLilka {
  let addedCredits = 0;
  let firstModel = '';
  for (const ext of matchedEvents) {
    addedCredits += safeCredits(ext.providerCredits);
    if (!firstModel && ext.rawModel.trim()) firstModel = ext.rawModel.trim();
  }

  const next = { ...call };
  if (addedCredits > 0) {
    next.providerCredits = (next.providerCredits ?? 0) + addedCredits;
  }
  if (shouldOverwriteRawModel(next) && firstModel) {
    next.rawModel = firstModel;
    next.hasGenericModel = false;
  }
  return next;
}

function buildEnrichedCallCopies<TLilka extends DedupLilkaCall, TExternal extends DedupExternalEvent>(
  call: TLilka,
  usableEvents: readonly TExternal[],
): TLilka[] {
  const groups = groupEventsByModel(usableEvents);
  const splitAcrossModels = groups.length > 1;
  const copies: TLilka[] = [];

  for (let index = 0; index < groups.length; index += 1) {
    const group = groups[index];
    const metrics = sumEventGroupMetrics(group.events);
    const useGroupModel = Boolean(group.modelLabel) && (splitAcrossModels || shouldOverwriteRawModel(call));
    copies.push({
      ...call,
      id: index === 0 ? call.id : `${call.id}::model:${index}`,
      inputTokens: metrics.inputTokens,
      outputTokens: metrics.outputTokens,
      cacheReadTokens: metrics.cacheReadTokens,
      cacheWriteTokens: metrics.cacheWriteTokens,
      cacheWrite1hTokens: metrics.cacheWrite1hTokens,
      reasoningTokens: metrics.reasoningTokens,
      totalTokens: metrics.totalTokens,
      providerCredits: (call.providerCredits ?? 0) + metrics.providerCredits,
      rawModel: useGroupModel ? group.modelLabel : call.rawModel,
      hasGenericModel: useGroupModel ? false : call.hasGenericModel,
      hasExactTokens: metrics.allExact,
      enrichedFromExternal: true,
      enrichedFromSource: metrics.enrichedFromSource,
      reasoningIncludedInOutput: metrics.reasoningIncludedInOutput,
    });
  }

  return copies;
}

function matchByAcpSessionId<TLilka extends DedupLilkaCall>(
  extSessionKey: string | null,
  occurredAtMs: number,
  acpCallsBySessionId: ReadonlyMap<string, TLilka[]>,
): TLilka | null {
  if (!extSessionKey) return null;
  const candidates = acpCallsBySessionId.get(extSessionKey);
  if (!candidates || candidates.length === 0) return null;

  const containing = candidates.filter((call) => isWithinCallGraceWindow(call, occurredAtMs));
  if (containing.length > 0) return pickClosestCall(containing, occurredAtMs);

  const nearest = pickClosestCall(candidates, occurredAtMs);
  return callIntervalDistanceMs(nearest, occurredAtMs) <= ACP_MATCH_MAX_DISTANCE_MS ? nearest : null;
}

@Injectable()
export class UsageProjectMatcherService {
  normalizePath(rawPath: string): string {
    const trimmed = rawPath.trim();
    if (!trimmed) return '';
    const expanded = PathHelper.expandUserHome(trimmed).replaceAll('\\', '/');
    const resolved = path.posix.normalize(expanded);
    if (resolved.length > 1 && resolved.endsWith('/')) return resolved.slice(0, -1);
    return resolved;
  }

  isLilkaWorkspaceTmpPath(cwd: string | null | undefined): boolean {
    if (!cwd?.trim()) return false;
    const normalized = cwd.trim().replaceAll('\\', '/');
    return normalized.includes(WORKSPACE_TMP_MARKER) || normalized.endsWith('/lilka-workspace-tmp');
  }

  extractWorkspaceTmpDigest(cwd: string | null | undefined): string | null {
    if (!cwd?.trim()) return null;
    const normalized = cwd.trim().replaceAll('\\', '/');
    const markerIndex = normalized.indexOf(WORKSPACE_TMP_MARKER);
    if (markerIndex === -1) return null;
    const segment = normalized
      .slice(markerIndex + WORKSPACE_TMP_MARKER.length)
      .split('/')[0]
      ?.trim();
    return segment && /^[a-f0-9]{16}$/i.test(segment) ? segment.toLowerCase() : null;
  }

  buildProjectIndex(projects: readonly MatchableLilkaProject[]): ProjectPathIndex {
    const byId = new Map<string, { id: string; name: string; isHome: boolean; localFolderPath: string | null }>();
    const state: RootRegistrarState = {
      entries: [],
      byWorkspaceTmpDigest: new Map(),
      seen: new Set(),
      normalize: (rawPath) => this.normalizePath(rawPath),
    };

    for (const project of projects) {
      const localPath = project.localFolderPath?.trim() || null;
      const isHome = Boolean(localPath && isHomeProjectPath(localPath));
      byId.set(project.id, { id: project.id, name: project.name, isHome, localFolderPath: localPath });
      registerRootCandidate(state, project, localPath, isHome, isHome);
      registerProjectSubprojects(state, project, localPath);
      registerProjectWorkspaceMembers(state, project);
    }

    state.entries.sort((left, right) => right.normalizedRoot.length - left.normalizedRoot.length || left.projectName.localeCompare(right.projectName));
    return { entries: state.entries, byId, byWorkspaceTmpDigest: state.byWorkspaceTmpDigest };
  }

  matchCwd(cwd: string | null | undefined, index: ProjectPathIndex, fallbackProjectName?: string | null): MatchedProjectResult {
    const tmpDigest = this.extractWorkspaceTmpDigest(cwd);
    const digestHit = tmpDigest ? index.byWorkspaceTmpDigest.get(tmpDigest) : undefined;
    if (digestHit) {
      return { projectId: digestHit.projectId, projectName: digestHit.projectName, kind: 'lilka', isHome: digestHit.isHome };
    }

    const normalizedCwd = cwd?.trim() ? this.normalizePath(cwd) : '';
    if (normalizedCwd && !this.isLilkaWorkspaceTmpPath(normalizedCwd)) {
      return matchNormalizedPath(normalizedCwd, index.entries, fallbackProjectName);
    }

    return matchFallbackProjectName(fallbackProjectName);
  }

  deduplicateAndEnrich<TLilka extends DedupLilkaCall, TExternal extends DedupExternalEvent>(
    lilkaCalls: readonly TLilka[],
    externalEvents: readonly TExternal[],
    projectIndex?: ProjectPathIndex,
  ): DeduplicateAndEnrichResult<TLilka, TExternal> {
    const { clonedLilka, acpCalls, acpCallsBySessionId } = indexAcpCalls(lilkaCalls);
    const matchedByCallId = new Map<string, TExternal[]>();
    const remainingExternal: TExternal[] = [];
    let deduplicatedCount = 0;

    for (const ext of externalEvents) {
      const matchedCall = this.findMatchingLilkaAcpCall(ext, acpCallsBySessionId, acpCalls, projectIndex);
      if (!matchedCall) {
        remainingExternal.push(ext);
        continue;
      }
      deduplicatedCount += 1;
      const bucket = matchedByCallId.get(matchedCall.id);
      if (bucket) bucket.push(ext);
      else matchedByCallId.set(matchedCall.id, [ext]);
    }

    const { outputCalls, enrichedCount } = applyMatchedEnrichments(clonedLilka, matchedByCallId);
    return { lilkaCalls: outputCalls, externalEvents: remainingExternal, deduplicatedCount, enrichedCount };
  }

  private findMatchingLilkaAcpCall<TLilka extends DedupLilkaCall, TExternal extends DedupExternalEvent>(
    ext: TExternal,
    acpCallsBySessionId: ReadonlyMap<string, TLilka[]>,
    acpCalls: readonly TLilka[],
    projectIndex?: ProjectPathIndex,
  ): TLilka | null {
    const extSessionKey = normalizeSessionKey(ext.sessionId);
    const sessionHit = matchByAcpSessionId(extSessionKey, ext.occurredAtMs, acpCallsBySessionId);
    if (sessionHit) return sessionHit;

    if (!this.isLilkaWorkspaceTmpPath(ext.cwd) || acpCalls.length === 0) return null;

    const extDigest = this.extractWorkspaceTmpDigest(ext.cwd);
    const expectedProjectId = extDigest ? (projectIndex?.byWorkspaceTmpDigest.get(extDigest)?.projectId ?? null) : null;
    const eligible = acpCalls.filter((call) => this.isWorkspaceTmpCandidate(call, ext.occurredAtMs, extSessionKey, extDigest, expectedProjectId));
    return eligible.length > 0 ? pickClosestCall(eligible, ext.occurredAtMs) : null;
  }

  private isWorkspaceTmpCandidate(
    call: DedupLilkaCall,
    occurredAtMs: number,
    extSessionKey: string | null,
    extDigest: string | null,
    expectedProjectId: string | null,
  ): boolean {
    if (callIntervalDistanceMs(call, occurredAtMs) > ACP_MATCH_MAX_DISTANCE_MS) return false;
    const callSessionKey = normalizeSessionKey(call.acpSessionId);
    if (extSessionKey && callSessionKey && extSessionKey !== callSessionKey) return false;
    if (expectedProjectId && call.projectId) return call.projectId === expectedProjectId;
    return Boolean(extDigest && call.cwd && this.extractWorkspaceTmpDigest(call.cwd) === extDigest);
  }
}

function indexAcpCalls<TLilka extends DedupLilkaCall>(
  lilkaCalls: readonly TLilka[],
): {
  clonedLilka: TLilka[];
  acpCalls: TLilka[];
  acpCallsBySessionId: Map<string, TLilka[]>;
} {
  const clonedLilka = lilkaCalls.map((call) => ({ ...call }));
  const acpCalls: TLilka[] = [];
  const acpCallsBySessionId = new Map<string, TLilka[]>();

  for (const call of clonedLilka) {
    if (call.providerKind === 'acp' || call.acpSessionId) acpCalls.push(call);
    const sessionKey = normalizeSessionKey(call.acpSessionId);
    if (!sessionKey) continue;
    const existing = acpCallsBySessionId.get(sessionKey);
    if (existing) existing.push(call);
    else acpCallsBySessionId.set(sessionKey, [call]);
  }

  return { clonedLilka, acpCalls, acpCallsBySessionId };
}

function applyMatchedEnrichments<TLilka extends DedupLilkaCall, TExternal extends DedupExternalEvent>(
  clonedLilka: readonly TLilka[],
  matchedByCallId: ReadonlyMap<string, TExternal[]>,
): { outputCalls: TLilka[]; enrichedCount: number } {
  const outputCalls: TLilka[] = [];
  let enrichedCount = 0;

  for (const call of clonedLilka) {
    const matchedEvents = matchedByCallId.get(call.id);
    if (!matchedEvents || matchedEvents.length === 0) {
      outputCalls.push(call);
      continue;
    }
    if (call.hasExactTokens) {
      outputCalls.push(enrichExactCallMetadata(call, matchedEvents));
      continue;
    }
    const usableEvents = matchedEvents.filter(hasUsableEnrichmentPayload);
    if (usableEvents.length === 0) {
      outputCalls.push(call);
      continue;
    }
    outputCalls.push(...buildEnrichedCallCopies(call, usableEvents));
    enrichedCount += 1;
  }

  return { outputCalls, enrichedCount };
}
