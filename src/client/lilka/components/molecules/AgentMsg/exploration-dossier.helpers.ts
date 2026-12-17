import type { AgentMsgToolCall } from './AgentMsg.helpers';

export interface ExplorationDossierCitation {
  readonly kind: string;
  readonly ref: string;
  readonly startLine?: number;
  readonly endLine?: number;
  readonly label?: string;
}

export interface ExplorationDossierFinding {
  readonly id: string;
  readonly category: string;
  readonly severity: 'critical' | 'high' | 'medium' | 'low' | 'info';
  readonly title: string;
  readonly summary: string;
  readonly confidence: number;
  readonly citations: readonly ExplorationDossierCitation[];
  readonly evidenceIds: readonly string[];
}

export interface ExplorationDossierEvidence {
  readonly id: string;
  readonly pack: string;
  readonly toolId: string;
  readonly step: number;
  readonly summary: string;
  readonly excerpt: string;
  readonly relevanceScore: number;
  readonly confidence?: number;
  readonly citations: readonly ExplorationDossierCitation[];
}

export interface ExplorationDossierTraceEntry {
  readonly sequence: number;
  readonly step: number;
  readonly kind: string;
  readonly toolId?: string;
  readonly selectedOptionId?: string;
  readonly confidence?: number;
  readonly stopProbability?: number;
  readonly relevanceScore?: number;
  readonly shardCount?: number;
  readonly beamSize?: number;
  readonly durationMs: number;
  readonly outcome: string;
}

export interface ExplorationDossierPresentation {
  readonly status: 'completed' | 'partial' | 'failed';
  readonly stopReason: string;
  readonly objective: string;
  readonly modelName: string;
  readonly providerName: string;
  readonly metrics: {
    readonly steps: number;
    readonly providerCalls: number;
    readonly toolExecutions: number;
    readonly evidenceCount: number;
    readonly findingCount: number;
    readonly durationMs: number;
  };
  readonly findings: readonly ExplorationDossierFinding[];
  readonly evidence: readonly ExplorationDossierEvidence[];
  readonly entityPoolStats: Record<string, number>;
  readonly trace: readonly ExplorationDossierTraceEntry[];
}

const VALID_SEVERITIES = new Set(['critical', 'high', 'medium', 'low', 'info']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asFiniteNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function parseJsonRecord(raw: string | undefined): Record<string, unknown> | null {
  if (!raw?.trim().startsWith('{')) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function parseCitations(raw: unknown): ExplorationDossierCitation[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => isRecord(item) && typeof item.ref === 'string' && item.ref.trim().length > 0)
    .map((item) => ({
      kind: asString(item.kind, 'file'),
      ref: item.ref as string,
      ...(typeof item.startLine === 'number' ? { startLine: item.startLine } : {}),
      ...(typeof item.endLine === 'number' ? { endLine: item.endLine } : {}),
      ...(typeof item.label === 'string' && item.label.trim() ? { label: item.label } : {}),
    }));
}

function parseFinding(raw: Record<string, unknown>, idx: number): ExplorationDossierFinding {
  const sev = asString(raw.severity, 'info');
  return {
    id: asString(raw.id, `finding:${idx + 1}`),
    category: asString(raw.category, 'observability'),
    severity: (VALID_SEVERITIES.has(sev) ? sev : 'info') as ExplorationDossierFinding['severity'],
    title: asString(raw.title, 'Finding'),
    summary: asString(raw.summary),
    confidence: asFiniteNumber(raw.confidence, 0),
    citations: parseCitations(raw.citations),
    evidenceIds: Array.isArray(raw.evidenceIds) ? raw.evidenceIds.filter((id): id is string => typeof id === 'string') : [],
  };
}

function parseEvidence(raw: Record<string, unknown>, idx: number): ExplorationDossierEvidence {
  return {
    id: asString(raw.id, `ev:${idx + 1}`),
    pack: asString(raw.pack, 'exploration'),
    toolId: asString(raw.toolId, 'probe'),
    step: asFiniteNumber(raw.step, 0),
    summary: asString(raw.summary),
    excerpt: asString(raw.excerpt),
    relevanceScore: asFiniteNumber(raw.relevanceScore, 2),
    ...(typeof raw.confidence === 'number' && Number.isFinite(raw.confidence) ? { confidence: raw.confidence } : {}),
    citations: parseCitations(raw.citations),
  };
}

function parseTraceEntry(raw: Record<string, unknown>, idx: number): ExplorationDossierTraceEntry {
  return {
    sequence: asFiniteNumber(raw.sequence, idx + 1),
    step: asFiniteNumber(raw.step, 0),
    kind: asString(raw.kind, 'probe'),
    ...(typeof raw.toolId === 'string' ? { toolId: raw.toolId } : {}),
    ...(typeof raw.selectedOptionId === 'string' ? { selectedOptionId: raw.selectedOptionId } : {}),
    ...(typeof raw.confidence === 'number' ? { confidence: raw.confidence } : {}),
    ...(typeof raw.stopProbability === 'number' ? { stopProbability: raw.stopProbability } : {}),
    ...(typeof raw.relevanceScore === 'number' ? { relevanceScore: raw.relevanceScore } : {}),
    ...(typeof raw.shardCount === 'number' ? { shardCount: raw.shardCount } : {}),
    ...(typeof raw.beamSize === 'number' ? { beamSize: raw.beamSize } : {}),
    durationMs: asFiniteNumber(raw.durationMs, 0),
    outcome: asString(raw.outcome),
  };
}

function parseEntityPoolStats(raw: unknown): Record<string, number> {
  if (!isRecord(raw)) return {};
  const stats: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) stats[k] = v;
  }
  return stats;
}

export function formatCitationRef(citation: ExplorationDossierCitation): string {
  if (citation.startLine === undefined) return citation.ref;
  const linePart =
    citation.endLine !== undefined && citation.endLine !== citation.startLine ? `L${citation.startLine}-${citation.endLine}` : `L${citation.startLine}`;
  return `${citation.ref}:${linePart}`;
}

export function formatDurationCompact(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0ms';
  return ms < 1_000 ? `${Math.round(ms)}ms` : `${(ms / 1_000).toFixed(1)}s`;
}

/**
 * Extracts a structured `ExplorationDossierPresentation` from a `decision_explore`
 * tool call output (both System 2 tool calls and pure System 1 agent stream runs).
 */
export function extractExplorationDossierPresentation(toolCall: AgentMsgToolCall): ExplorationDossierPresentation | null {
  const name = toolCall.name.trim().toLowerCase();
  if (name !== 'decision_explore' && !name.endsWith(':decision_explore')) return null;
  const parsed = parseJsonRecord(toolCall.out);
  if (!parsed || !isRecord(parsed.metrics) || !isRecord(parsed.model)) return null;

  const rawStatus = parsed.status;
  if (rawStatus !== 'completed' && rawStatus !== 'partial' && rawStatus !== 'failed') return null;

  const findings = Array.isArray(parsed.findings) ? parsed.findings.filter(isRecord).map(parseFinding) : [];
  const evidence = Array.isArray(parsed.evidence) ? parsed.evidence.filter(isRecord).map(parseEvidence) : [];
  const trace = Array.isArray(parsed.trace) ? parsed.trace.filter(isRecord).map(parseTraceEntry) : [];

  return {
    status: rawStatus,
    stopReason: asString(parsed.stopReason, 'completed'),
    objective: asString(parsed.objective),
    modelName: asString(parsed.model.name, 'system1'),
    providerName: asString(parsed.model.provider, 'decision'),
    metrics: {
      steps: asFiniteNumber(parsed.metrics.steps),
      providerCalls: asFiniteNumber(parsed.metrics.providerCalls),
      toolExecutions: asFiniteNumber(parsed.metrics.toolExecutions),
      evidenceCount: asFiniteNumber(parsed.metrics.evidenceCount, evidence.length),
      findingCount: asFiniteNumber(parsed.metrics.findingCount, findings.length),
      durationMs: asFiniteNumber(parsed.metrics.durationMs),
    },
    findings,
    evidence,
    entityPoolStats: parseEntityPoolStats(parsed.entityPoolStats),
    trace,
  };
}
