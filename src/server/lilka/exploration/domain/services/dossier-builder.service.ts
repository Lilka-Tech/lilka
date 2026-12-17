import { Injectable } from '@nestjs/common';
import type {
  ExplorationCitation,
  ExplorationDossier,
  ExplorationEvidenceItem,
  ExplorationFinding,
  ExplorationTraceEntry,
} from '@/server/shared/types/decision-exploration';
import type { ExplorationDecisionModelDescriptor } from '../contracts/decision-client.contract';

export interface BuildDossierInput {
  readonly status: ExplorationDossier['status'];
  readonly stopReason: string;
  readonly objective: string;
  readonly model: ExplorationDecisionModelDescriptor;
  readonly steps: number;
  readonly providerCalls: number;
  readonly toolExecutions: number;
  readonly durationMs: number;
  readonly evidence: readonly ExplorationEvidenceItem[];
  readonly findings: readonly ExplorationFinding[];
  readonly entityPoolStats: Record<string, number>;
  readonly trace: readonly ExplorationTraceEntry[];
}

const SEVERITY_RANK: Record<ExplorationFinding['severity'], number> = {
  critical: 5,
  high: 4,
  medium: 3,
  low: 2,
  info: 1,
};

function dedupeCitations(citations: readonly ExplorationCitation[]): ExplorationCitation[] {
  const seen = new Set<string>();
  const out: ExplorationCitation[] = [];
  for (const citation of citations) {
    const key = `${citation.kind}:${citation.ref}:${citation.startLine ?? ''}:${citation.endLine ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(citation);
  }
  return out;
}

function formatCitation(citation: ExplorationCitation): string {
  const range =
    citation.startLine !== undefined
      ? citation.endLine !== undefined && citation.endLine !== citation.startLine
        ? `:${citation.startLine}-${citation.endLine}`
        : `:${citation.startLine}`
      : '';
  return `\`${citation.ref}${range}\`${citation.label ? ` (${citation.label})` : ''}`;
}

function renderFindingsSection(findings: readonly ExplorationFinding[]): string[] {
  if (findings.length === 0) return [];
  const lines = ['', '### Findings'];
  for (const finding of findings) {
    const cites = finding.citations.map(formatCitation).join(', ');
    lines.push(`- **[${finding.severity.toUpperCase()} / ${finding.category}] ${finding.title}** (confidence: ${(finding.confidence * 100).toFixed(0)}%)`);
    lines.push(`  - ${finding.summary}`);
    if (cites) lines.push(`  - Citations: ${cites}`);
  }
  return lines;
}

function renderEvidenceItemLines(item: ExplorationEvidenceItem): string[] {
  const lines = [`- **[${item.id}] \`${item.toolId}\`** (relevance: ${item.relevanceScore.toFixed(1)}/4) — ${item.summary}`];
  const cites = item.citations.slice(0, 6).map(formatCitation).join(', ');
  if (cites) lines.push(`  - Citations: ${cites}`);
  const compact = item.excerpt.trim().slice(0, 600);
  if (compact) {
    lines.push(
      '  ```text',
      ...compact
        .split('\n')
        .slice(0, 16)
        .map((l) => `  ${l}`),
      '  ```',
    );
  }
  return lines;
}

function renderEvidenceSection(evidence: readonly ExplorationEvidenceItem[]): string[] {
  if (evidence.length === 0) return ['', '_No concrete evidence items were collected within the exploration budget._'];
  return ['', '### Ranked Evidence', ...evidence.slice(0, 15).flatMap(renderEvidenceItemLines)];
}

@Injectable()
export class DossierBuilderService {
  build(input: BuildDossierInput): ExplorationDossier {
    const rankedEvidence = [...input.evidence]
      .map((item) => ({ ...item, citations: dedupeCitations(item.citations) }))
      .sort((a, b) => b.relevanceScore - a.relevanceScore || (b.confidence ?? 0) - (a.confidence ?? 0) || a.step - b.step);

    const rankedFindings = [...input.findings]
      .map((finding) => ({ ...finding, citations: dedupeCitations(finding.citations) }))
      .sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || b.confidence - a.confidence);

    const partial: Omit<ExplorationDossier, 'markdown'> = {
      status: input.status,
      stopReason: input.stopReason,
      objective: input.objective,
      model: { id: input.model.id, name: input.model.name, provider: input.model.providerName, contextWindow: input.model.contextWindow ?? null },
      metrics: {
        steps: input.steps,
        providerCalls: input.providerCalls,
        toolExecutions: input.toolExecutions,
        evidenceCount: rankedEvidence.length,
        findingCount: rankedFindings.length,
        durationMs: Math.max(0, Math.round(input.durationMs)),
      },
      evidence: rankedEvidence,
      findings: rankedFindings,
      entityPoolStats: input.entityPoolStats,
      trace: [...input.trace],
    };

    return { ...partial, markdown: this.renderMarkdown(partial) };
  }

  renderMarkdown(dossier: Omit<ExplorationDossier, 'markdown'>): string {
    const lines = [
      '## Exploration Dossier',
      '',
      `- **Objective**: ${dossier.objective}`,
      `- **Status**: \`${dossier.status}\` (\`${dossier.stopReason}\`)`,
      `- **Decision Model**: \`${dossier.model.provider}/${dossier.model.name}\``,
      `- **Coverage**: ${dossier.metrics.steps} step(s), ${dossier.metrics.providerCalls} decision call(s), ${dossier.metrics.toolExecutions} read-only probe(s), ${dossier.metrics.evidenceCount} evidence item(s), ${dossier.metrics.findingCount} finding(s) in ${dossier.metrics.durationMs}ms`,
      ...renderFindingsSection(dossier.findings),
      ...renderEvidenceSection(dossier.evidence),
    ];

    const poolEntries = Object.entries(dossier.entityPoolStats);
    if (poolEntries.length > 0) {
      lines.push('', '### Harvested Entity Pool', poolEntries.map(([kind, count]) => `\`${kind}\`: ${count}`).join(' · '));
    }
    return lines.join('\n');
  }
}
