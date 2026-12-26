import type { HandoffPlaybookStep } from '@/shared/models/handoff.schema';

export interface PlaybookMatchCandidate {
  readonly id: string;
  readonly bundleId: string;
  readonly appName: string;
  readonly intentTitle: string;
  readonly keywords: readonly string[];
  readonly steps: readonly HandoffPlaybookStep[];
  readonly successCount: number;
}

export interface ScoredPlaybook {
  readonly playbook: PlaybookMatchCandidate;
  readonly score: number;
  readonly lexicalScore: number;
  readonly semanticScore?: number;
}

export interface RankPlaybooksOptions {
  readonly bundleId?: string | null;
  readonly limit?: number;
  readonly includeCrossApp?: boolean;
  readonly queryVector?: readonly number[];
  readonly playbookVectors?: ReadonlyMap<string, readonly number[]>;
}

const STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'to',
  'in',
  'on',
  'of',
  'for',
  'and',
  'or',
  'o',
  'os',
  'as',
  'de',
  'do',
  'da',
  'em',
  'no',
  'na',
  'para',
  'com',
  'um',
  'uma',
]);

export function tokenizePlaybookText(input: string): string[] {
  const normalized = input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const rawTokens = normalized.split(/[^a-z0-9]+/).filter((token) => token.length >= 2 && !STOP_WORDS.has(token));
  return [...new Set(rawTokens)];
}

export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 0;
  return Math.max(0, Math.min(1, dot / denom));
}

function computeLexicalScore(queryTokens: readonly string[], queryLower: string, candidate: PlaybookMatchCandidate): number {
  if (queryTokens.length === 0) {
    return Math.min(0.2, Math.log1p(Math.max(0, candidate.successCount)) * 0.05);
  }

  const titleTokens = new Set(tokenizePlaybookText(candidate.intentTitle));
  const keywordTokens = new Set(candidate.keywords.flatMap((kw) => tokenizePlaybookText(kw)));
  const appTokens = new Set(tokenizePlaybookText(candidate.appName));
  const stepTokens = new Set(candidate.steps.flatMap((step) => tokenizePlaybookText(`${step.note ?? ''} ${step.queryText ?? ''}`)));

  let hitWeight = 0;
  for (const token of queryTokens) {
    if (titleTokens.has(token)) {
      hitWeight += 1.0;
    } else if (keywordTokens.has(token)) {
      hitWeight += 0.9;
    } else if (stepTokens.has(token)) {
      hitWeight += 0.5;
    } else if (appTokens.has(token)) {
      hitWeight += 0.35;
    } else if ([...titleTokens, ...keywordTokens].some((candidateToken) => candidateToken.startsWith(token) || token.startsWith(candidateToken))) {
      hitWeight += 0.45;
    }
  }

  const normalizedOverlap = Math.min(1, hitWeight / queryTokens.length);
  const phraseBonus = candidate.keywords.some((kw) => kw.trim().length > 2 && queryLower.includes(kw.toLowerCase())) ? 0.2 : 0;
  const usageBonus = Math.min(0.12, Math.log1p(Math.max(0, candidate.successCount)) * 0.04);

  return Math.min(1, normalizedOverlap * 0.78 + phraseBonus + usageBonus);
}

function computeSemanticScore(
  playbookId: string,
  queryVector: readonly number[] | undefined,
  playbookVectors: ReadonlyMap<string, readonly number[]> | undefined,
): number | undefined {
  if (!queryVector || queryVector.length === 0) return undefined;
  const candidateVector = playbookVectors?.get(playbookId);
  if (!candidateVector || candidateVector.length === 0) return undefined;
  return cosineSimilarity(queryVector, candidateVector);
}

function scoreSinglePlaybook(
  playbook: PlaybookMatchCandidate,
  queryTokens: readonly string[],
  queryLower: string,
  targetBundle: string,
  options?: RankPlaybooksOptions,
): ScoredPlaybook {
  const lexicalScore = computeLexicalScore(queryTokens, queryLower, playbook);
  const sameBundleBoost = targetBundle && playbook.bundleId.trim().toLowerCase() === targetBundle ? 0.25 : 0;
  const semanticScore = computeSemanticScore(playbook.id, options?.queryVector, options?.playbookVectors);
  const combinedBase = semanticScore !== undefined ? lexicalScore * 0.55 + semanticScore * 0.45 : lexicalScore;

  return {
    playbook,
    score: Math.min(1.25, combinedBase + sameBundleBoost),
    lexicalScore,
    ...(semanticScore !== undefined ? { semanticScore } : {}),
  };
}

export function rankPlaybooks(playbooks: readonly PlaybookMatchCandidate[], query: string, options?: RankPlaybooksOptions): ScoredPlaybook[] {
  const limit = Math.max(1, Math.min(options?.limit ?? 5, 20));
  const targetBundle = options?.bundleId?.trim().toLowerCase() ?? '';
  const includeCrossApp = options?.includeCrossApp ?? !targetBundle;

  const filtered = targetBundle ? playbooks.filter((item) => includeCrossApp || item.bundleId.trim().toLowerCase() === targetBundle) : [...playbooks];

  const queryLower = query.toLowerCase();
  const queryTokens = tokenizePlaybookText(query);
  const scored = filtered.map((playbook) => scoreSinglePlaybook(playbook, queryTokens, queryLower, targetBundle, options));

  scored.sort((a, b) => b.score - a.score || b.playbook.successCount - a.playbook.successCount);
  return scored.slice(0, limit);
}
