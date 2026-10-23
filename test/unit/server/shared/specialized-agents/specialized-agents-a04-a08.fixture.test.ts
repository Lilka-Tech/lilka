import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AgentIoProfileSchema } from '@/server/shared/specialized-agents/agent-io-profile.schema';
import {
  DocumentExtractionV1Schema,
  DocumentSummaryV1Schema,
  OptimizationReportV1Schema,
  OUTPUT_CONTRACT_IDS,
  REGISTERED_OUTPUT_CONTRACTS,
  TextClassificationV1Schema,
  TypedDecisionsV1Schema,
  validateRegisteredOutputEnvelope,
} from '@/server/shared/specialized-agents/output-contracts.registry';

type Recipe = {
  id: string;
  agent: {
    toolRefs: string[];
    toolBindings?: Record<string, unknown>;
    ioProfile?: unknown;
    modelPolicy: { requirements: { supportsTools: boolean; outputContract?: { id: string; version: number } } };
  };
};

const fixturePath = resolve(process.cwd(), 'test/fixtures/agents/specialized-agents-a04-a08.json');
const manifest = JSON.parse(readFileSync(fixturePath, 'utf8')) as { manifestVersion: number; recipes: Recipe[] };

const RECIPE_CONTRACTS: Record<string, { id: string; version: 1 }> = {
  A04: { id: OUTPUT_CONTRACT_IDS.documentSummary, version: 1 },
  A05: { id: OUTPUT_CONTRACT_IDS.documentExtraction, version: 1 },
  A06: { id: OUTPUT_CONTRACT_IDS.textClassification, version: 1 },
  A07: { id: OUTPUT_CONTRACT_IDS.typedDecisions, version: 1 },
  A08: { id: OUTPUT_CONTRACT_IDS.optimizationReport, version: 1 },
};

const ENVELOPE_SAMPLES: Record<string, unknown> = {
  A04: {
    kind: 'document-summary/v1',
    summary: 'Resumo sintético para fixture.',
    sourceReferences: [{ kind: 'artifact', ref: 'fixture://doc/synthetic-001' }],
  },
  A05: {
    kind: 'document-extraction/v1',
    fields: { title: 'Contrato', amount: null },
    evidence: [{ field: 'title', sourceRef: 'fixture://doc/synthetic-001', span: 'Contrato', verified: false }],
  },
  A06: {
    kind: 'text-classification/v1',
    mode: 'multi',
    labels: [
      { id: 'urgente', score: 0.82, selected: true },
      { id: 'financeiro', score: 0.41, selected: false },
    ],
    interpretation: 'Urgência operacional sem confirmação financeira.',
  },
  A07: {
    kind: 'typed-decisions/v1',
    answers: [
      { questionId: 'next_action', type: 'choice', value: 'investigate' },
      { questionId: 'risk_score', type: 'score', value: 0.62 },
    ],
  },
  A08: {
    kind: 'optimization-report/v1',
    findings: ['Sequência do agente repete chamadas HTTP redundantes.'],
    evidence: ['trace://fixture/run-001'],
    proposals: ['Consolidar tool calls em um único passo determinístico.'],
    uncertainty: 'Impacto de latência não medido em produção.',
  },
};

describe('specialized agents A04-A08 recipe fixtures', () => {
  it('lists M2 recipes with registered output contracts', () => {
    expect(manifest.manifestVersion).toBe(1);
    expect(manifest.recipes.map((recipe) => recipe.id)).toEqual(['A04', 'A05', 'A06', 'A07', 'A08']);
    for (const recipe of manifest.recipes) {
      const expected = RECIPE_CONTRACTS[recipe.id];
      expect(expected).toBeDefined();
      expect(REGISTERED_OUTPUT_CONTRACTS.some((entry) => entry.id === expected.id && entry.version === expected.version)).toBe(true);
    }
  });

  it('parses ioProfile and aligns modelPolicy for every recipe', () => {
    for (const recipe of manifest.recipes) {
      const profile = AgentIoProfileSchema.parse(recipe.agent.ioProfile);
      const expected = RECIPE_CONTRACTS[recipe.id]!;
      expect(profile.outputContract).toEqual(expected);
      expect(recipe.agent.modelPolicy.requirements.outputContract).toEqual(expected);
    }
  });

  it('validates synthetic envelope samples against registry schemas', () => {
    for (const recipe of manifest.recipes) {
      const contract = RECIPE_CONTRACTS[recipe.id]!;
      const sample = ENVELOPE_SAMPLES[recipe.id];
      expect(validateRegisteredOutputEnvelope(contract, sample)).toEqual({ ok: true });
    }
    expect(DocumentSummaryV1Schema.safeParse(ENVELOPE_SAMPLES.A04).success).toBe(true);
    expect(DocumentExtractionV1Schema.safeParse(ENVELOPE_SAMPLES.A05).success).toBe(true);
    expect(TextClassificationV1Schema.safeParse(ENVELOPE_SAMPLES.A06).success).toBe(true);
    expect(TypedDecisionsV1Schema.safeParse(ENVELOPE_SAMPLES.A07).success).toBe(true);
    expect(OptimizationReportV1Schema.safeParse(ENVELOPE_SAMPLES.A08).success).toBe(true);
  });

  it('declares HTTP auth by reference only for tool-backed recipes', () => {
    const exported = JSON.stringify(manifest);
    expect(exported).not.toMatch(/secret|tokenValue|apiKey|ScaleDown/i);
    for (const id of ['A05', 'A06', 'A07'] as const) {
      const recipe = manifest.recipes.find((entry) => entry.id === id);
      expect(recipe?.agent.toolRefs).toEqual(['http_request']);
      expect(recipe?.agent.toolBindings?.http_request).toBeDefined();
    }
    const a08 = manifest.recipes.find((recipe) => recipe.id === 'A08');
    expect(a08?.agent.toolRefs).toEqual(['list_agents', 'read_conversation_messages']);
    expect(a08?.agent.toolBindings).toBeUndefined();
  });
});
