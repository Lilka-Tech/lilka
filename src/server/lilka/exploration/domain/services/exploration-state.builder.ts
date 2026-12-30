import { Injectable } from '@nestjs/common';
import type { ExplorationBudget, ExplorationEvidenceItem, ExplorationFinding, ExplorationHints } from '@/server/shared/types/decision-exploration';
import type { ExplorationOptionItem } from '../contracts/exploration-pack.contract';
import type { EntityPool } from './entity-pool.service';

export interface BuildExplorationStateInput {
  readonly objective: string;
  readonly focus?: string;
  readonly hints?: ExplorationHints;
  readonly step: number;
  readonly budget: ExplorationBudget;
  readonly providerCallsUsed: number;
  readonly toolExecutionsUsed: number;
  readonly modelContextWindow?: number | null;
  readonly catalogs: Map<string, ExplorationOptionItem[]>;
  readonly entityPool: EntityPool;
  readonly evidence: readonly ExplorationEvidenceItem[];
  readonly findings: readonly ExplorationFinding[];
  readonly visitedProbes: readonly string[];
  /** Emits an ultra-compact state tuned for tool selection on smaller-window encoders (<= 8192 tokens). */
  readonly compactForToolSelection?: boolean;
}

type CompactionTier = readonly [number, number, number, number, number];

const SMALL_WINDOW_TIERS: readonly CompactionTier[] = [
  [4, 6, 480, 12, 12],
  [3, 4, 280, 8, 8],
  [2, 2, 180, 5, 5],
];

const LARGE_WINDOW_TIERS: readonly CompactionTier[] = [
  [12, 32, 3_600, 40, 60],
  [8, 20, 2_000, 25, 40],
  [6, 12, 1_000, 15, 25],
  [4, 8, 500, 10, 15],
  [2, 4, 240, 6, 8],
];

function summarizeCatalogs(catalogs: Map<string, ExplorationOptionItem[]>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [key, items] of catalogs.entries()) {
    out[key] = items.slice(0, 60).map((item) => item.label.slice(0, 140));
  }
  return out;
}

function buildCompactState(input: BuildExplorationStateInput, recentEvidence: readonly ExplorationEvidenceItem[]): Record<string, unknown> {
  const focus = input.focus?.trim();
  return {
    objective: input.objective,
    ...(focus ? { agentFocus: focus.slice(0, 360) } : {}),
    ...(input.hints ? { hints: input.hints } : {}),
    progress: {
      step: input.step,
      remainingSteps: Math.max(0, input.budget.maxSteps - input.step),
      evidenceCollected: input.evidence.length,
      findingsCollected: input.findings.length,
    },
    ...(recentEvidence.length > 0 ? { lastStepSummary: recentEvidence.slice(0, 3).map((item) => `${item.toolId}: ${item.summary.slice(0, 180)}`) } : {}),
    ...(input.findings.length > 0 ? { findings: input.findings.slice(0, 6).map((f) => `${f.severity}/${f.category}: ${f.title.slice(0, 120)}`) } : {}),
    ...(input.visitedProbes.length > 0 ? { alreadyRan: input.visitedProbes.slice(-8) } : {}),
    entityCounts: input.entityPool.stats(),
  };
}

function buildFullTierPayload(
  input: BuildExplorationStateInput,
  recentEvidence: readonly ExplorationEvidenceItem[],
  olderEvidence: readonly ExplorationEvidenceItem[],
  catalogsSummary: Record<string, string[]>,
  tier: CompactionTier,
): Record<string, unknown> {
  const [recentLimit, olderLimit, excerptChars, entityPerKind, catalogPerKey] = tier;
  const focus = input.focus?.trim();
  return {
    objective: input.objective,
    ...(focus ? { agentFocus: focus.slice(0, 1_000) } : {}),
    ...(input.hints ? { hints: input.hints } : {}),
    progress: {
      step: input.step,
      remainingSteps: Math.max(0, input.budget.maxSteps - input.step),
      evidenceCollected: input.evidence.length,
      findingsCollected: input.findings.length,
    },
    recentObservations: recentEvidence.slice(0, recentLimit).map((item) => ({
      id: item.id,
      tool: item.toolId,
      summary: item.summary,
      excerpt: item.excerpt.slice(0, excerptChars),
      citations: item.citations.slice(0, 6),
    })),
    ...(input.findings.length > 0
      ? {
          findings: input.findings.slice(0, 12).map((finding) => ({
            id: finding.id,
            category: finding.category,
            severity: finding.severity,
            title: finding.title,
            confidence: finding.confidence,
          })),
        }
      : {}),
    ...(input.visitedProbes.length > 0 ? { alreadyRan: input.visitedProbes.slice(-20) } : {}),
    rankedEvidence: olderEvidence.slice(0, olderLimit).map((item) => ({
      id: item.id,
      tool: item.toolId,
      score: item.relevanceScore,
      summary: item.summary,
      excerpt: item.excerpt.slice(0, Math.floor(excerptChars * 0.5)),
      citations: item.citations.slice(0, 4),
    })),
    entityPool: input.entityPool.summary(entityPerKind),
    catalogs: Object.fromEntries(Object.entries(catalogsSummary).map(([k, list]) => [k, list.slice(0, catalogPerKey)])),
  };
}

@Injectable()
export class ExplorationStateBuilder {
  build(input: BuildExplorationStateInput): Record<string, unknown> {
    const contextCharBudget =
      input.modelContextWindow && input.modelContextWindow > 0 ? Math.floor(input.modelContextWindow * 2.4 * 0.72) : input.budget.maxStateBytes;
    const maxBytes = Math.max(2_048, Math.min(input.budget.maxStateBytes, contextCharBudget));
    const latestStep = input.step > 0 ? input.step - 1 : -1;
    const recentEvidence = input.evidence.filter((item) => item.step === latestStep);

    if (input.compactForToolSelection) return buildCompactState(input, recentEvidence);

    const olderEvidence = input.evidence.filter((item) => item.step !== latestStep).sort((a, b) => b.relevanceScore - a.relevanceScore || b.step - a.step);
    const catalogsSummary = summarizeCatalogs(input.catalogs);
    const tiers = maxBytes <= 12_000 ? SMALL_WINDOW_TIERS : LARGE_WINDOW_TIERS;

    for (const tier of tiers) {
      const candidate = buildFullTierPayload(input, recentEvidence, olderEvidence, catalogsSummary, tier);
      if (Buffer.byteLength(JSON.stringify(candidate), 'utf8') <= maxBytes) return candidate;
    }
    return buildFullTierPayload(input, recentEvidence, olderEvidence, catalogsSummary, [2, 2, 140, 4, 4]);
  }
}
