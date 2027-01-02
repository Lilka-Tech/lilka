import { describe, expect, test } from 'bun:test';
import { DossierBuilderService } from '@/server/lilka/exploration/domain/services/dossier-builder.service';
import { EntityPool } from '@/server/lilka/exploration/domain/services/entity-pool.service';
import { ExplorationStateBuilder } from '@/server/lilka/exploration/domain/services/exploration-state.builder';
import { DEFAULT_EXPLORATION_BUDGET, type ExplorationEvidenceItem } from '@/server/shared/types/decision-exploration';

describe('ExplorationStateBuilder & DossierBuilderService', () => {
  test('enforces tight byte budgets while preserving pinned objective and high-score evidence', () => {
    const stateBuilder = new ExplorationStateBuilder();
    const pool = new EntityPool();
    pool.add('path', 'src/core.ts', { pinned: true });
    const bigExcerpt = 'x'.repeat(8_000);
    const evidence: ExplorationEvidenceItem[] = Array.from({ length: 25 }, (_, i) => ({
      id: `ev:${i + 1}`,
      pack: 'filesystem',
      toolId: 'fs_read_files',
      step: i % 5,
      summary: `Evidence ${i + 1}`,
      excerpt: bigExcerpt,
      arguments: { path: `src/file-${i}.ts` },
      citations: [{ kind: 'file', ref: `src/file-${i}.ts`, startLine: 1, endLine: 20 }],
      relevanceScore: i === 7 ? 4 : 1,
    }));

    const state = stateBuilder.build({
      objective: 'Locate critical auth bug',
      step: 6,
      budget: { ...DEFAULT_EXPLORATION_BUDGET, maxStateBytes: 12_000 },
      providerCallsUsed: 6,
      toolExecutionsUsed: 10,
      modelContextWindow: 16_000,
      catalogs: new Map(),
      entityPool: pool,
      evidence,
      findings: [],
      visitedProbes: [],
    });

    expect(Buffer.byteLength(JSON.stringify(state), 'utf8')).toBeLessThanOrEqual(12_000);
    expect(state.objective).toBe('Locate critical auth bug');
    const ranked = state.rankedEvidence as Array<{ id: string; score: number }>;
    expect(ranked[0]?.id).toBe('ev:8');
    expect(ranked[0]?.score).toBe(4);
  });

  test('ranks evidence, deduplicates citations, and renders deterministic Markdown dossier', () => {
    const builder = new DossierBuilderService();
    const dossier = builder.build({
      status: 'completed',
      stopReason: 'stop_confidence_reached',
      objective: 'Find checkout timeout root cause',
      model: { id: 'm1', name: 'jev-latest', providerName: 'typesafe', baseUrl: 'https://api.typesafe.ai/v1', contextWindow: 1_000_000 },
      steps: 3,
      providerCalls: 5,
      toolExecutions: 6,
      durationMs: 420,
      evidence: [
        {
          id: 'ev:1',
          pack: 'filesystem',
          toolId: 'fs_read_files',
          step: 1,
          summary: 'Low relevance config',
          excerpt: 'timeout = 5000',
          arguments: { path: 'config.ts' },
          citations: [{ kind: 'file', ref: 'config.ts', startLine: 1, endLine: 5 }],
          relevanceScore: 1,
        },
        {
          id: 'ev:2',
          pack: 'code',
          toolId: 'code_read_symbol',
          step: 2,
          summary: 'Unawaited lock release in processCheckout',
          excerpt: 'lock.release();',
          arguments: { symbolRef: 'src/checkout.ts#processCheckout' },
          citations: [
            { kind: 'symbol', ref: 'src/checkout.ts', startLine: 40, endLine: 65, label: 'function processCheckout' },
            { kind: 'symbol', ref: 'src/checkout.ts', startLine: 40, endLine: 65, label: 'function processCheckout' },
          ],
          relevanceScore: 4,
        },
      ],
      findings: [
        {
          id: 'finding:1',
          category: 'concurrency',
          severity: 'high',
          title: 'concurrency detected in src/checkout.ts',
          summary: 'Missing await on lock.release()',
          confidence: 0.91,
          citations: [{ kind: 'symbol', ref: 'src/checkout.ts', startLine: 40, endLine: 65 }],
          evidenceIds: ['ev:2'],
        },
      ],
      entityPoolStats: { path: 3, symbol: 4 },
      trace: [],
    });

    expect(dossier.evidence[0]?.id).toBe('ev:2');
    expect(dossier.evidence[0]?.citations).toHaveLength(1);
    expect(dossier.markdown).toContain('## Exploration Dossier');
    expect(dossier.markdown).toContain('[HIGH / concurrency]');
    expect(dossier.markdown).toContain('`src/checkout.ts:40-65`');
  });

  test('injects agentFocus into both compact and full exploration states when focus is supplied', () => {
    const stateBuilder = new ExplorationStateBuilder();
    const baseInput = {
      objective: 'Audit login flow',
      focus: 'Prioritize race conditions and permission checks across modified files.',
      step: 1,
      budget: DEFAULT_EXPLORATION_BUDGET,
      providerCallsUsed: 0,
      toolExecutionsUsed: 0,
      modelContextWindow: 8_192,
      catalogs: new Map(),
      entityPool: new EntityPool(),
      evidence: [],
      findings: [],
      visitedProbes: [],
    };
    const compact = stateBuilder.build({ ...baseInput, compactForToolSelection: true });
    const full = stateBuilder.build(baseInput);
    expect(compact.agentFocus).toBe('Prioritize race conditions and permission checks across modified files.');
    expect(full.agentFocus).toBe('Prioritize race conditions and permission checks across modified files.');
  });
});
