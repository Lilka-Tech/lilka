import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CONTEXT_COMPRESSOR_IO_PROFILE_V1 } from '@/server/shared/constants/context-compressor.constants';
import { AgentIoProfileSchema } from '@/server/shared/specialized-agents/agent-io-profile.schema';
import {
  CONTEXT_COMPRESSION_CONTRACT_V1,
  CONTEXT_COMPRESSION_SUMMARY_MAX_CHARS,
  decodeCompressionHookPayload,
  encodeCompressionPayload,
  parseCompressionAgentOutput,
  validateContextCompressionSummary,
} from '@/server/shared/specialized-agents/context-compression.contract';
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

describe('context compressor A01-A03 recipe seeds', () => {
  const manifest = JSON.parse(readFileSync(resolve(process.cwd(), 'test/fixtures/agents/context-compressor-recipes-a01-a03.json'), 'utf8')) as {
    manifestVersion: number;
    recipes: Recipe[];
  };

  it('keeps one legacy baseline and two valid optional v1 profiles', () => {
    expect(manifest.manifestVersion).toBe(1);
    expect(manifest.recipes.map((recipe) => recipe.id)).toEqual(['A01', 'A02', 'A03']);
    expect(manifest.recipes[0]?.agent.ioProfile).toBeUndefined();
    for (const recipe of manifest.recipes.slice(1)) {
      expect(AgentIoProfileSchema.parse(recipe.agent.ioProfile)).toEqual(CONTEXT_COMPRESSOR_IO_PROFILE_V1);
      expect(recipe.agent.modelPolicy.requirements.outputContract).toEqual({ id: 'context-compression', version: 1 });
    }
  });

  it('declares A03 auth by reference without exporting credential values or ScaleDown', () => {
    const a03 = manifest.recipes.find((recipe) => recipe.id === 'A03');
    expect(a03?.agent.toolRefs).toEqual(['http_request']);
    expect(a03?.agent.toolBindings).toEqual({
      http_request: {
        version: 1,
        auth: [{ ref: 'compressorApiToken', target: { kind: 'header', name: 'Authorization', scheme: 'bearer' } }],
      },
    });
    expect(JSON.stringify(manifest)).not.toMatch(/secret|tokenValue|apiKey|ScaleDown/i);
  });
});

describe('context-compression contract', () => {
  it('round-trips legacy compression-result payloads', () => {
    const encoded = encodeCompressionPayload('  kept summary  ');
    expect(JSON.parse(encoded)).toEqual({ kind: 'compression-result', summary: 'kept summary' });
    expect(decodeCompressionHookPayload(encoded)).toEqual({ summary: 'kept summary' });
  });

  it('accepts v1 envelopes and rejects malformed, unknown, or truncated kinds', () => {
    const valid = JSON.stringify({ kind: CONTEXT_COMPRESSION_CONTRACT_V1, summary: 'v1 summary' });
    expect(parseCompressionAgentOutput(valid)).toMatchObject({ ok: true, summary: 'v1 summary', contract: CONTEXT_COMPRESSION_CONTRACT_V1 });
    expect(parseCompressionAgentOutput(JSON.stringify({ kind: 'context-compression/v1', summary: '' }))).toMatchObject({ ok: false, code: 'V1_MALFORMED' });
    expect(parseCompressionAgentOutput(JSON.stringify({ kind: 'other-contract/v9', summary: 'nope' }))).toMatchObject({ ok: false, code: 'V1_UNKNOWN_KIND' });
    expect(parseCompressionAgentOutput(JSON.stringify({ kind: CONTEXT_COMPRESSION_CONTRACT_V1, summary: 'done', meta: { truncated: true } }))).toMatchObject({
      ok: false,
      code: 'V1_MALFORMED',
    });
  });

  it('treats plain assistant text as legacy and enforces size and ratio gates', () => {
    expect(parseCompressionAgentOutput('Plain legacy summary')).toMatchObject({ ok: true, contract: 'legacy-text', summary: 'Plain legacy summary' });
    expect(parseCompressionAgentOutput('   ')).toMatchObject({ ok: false, code: 'OUTPUT_EMPTY' });
    expect(parseCompressionAgentOutput('{not json')).toMatchObject({ ok: true, contract: 'legacy-text' });

    const oversized = 'x'.repeat(CONTEXT_COMPRESSION_SUMMARY_MAX_CHARS + 1);
    expect(validateContextCompressionSummary(oversized)).toMatchObject({ ok: false, code: 'OUTPUT_TOO_LARGE' });
    expect(validateContextCompressionSummary('too long for ratio', { sourceTextChars: 10, maxOutputRatio: 0.5 })).toMatchObject({
      ok: false,
      code: 'OUTPUT_RATIO_EXCEEDED',
    });
    expect(validateContextCompressionSummary('ok', { sourceTextChars: 100 })).toMatchObject({ ok: true, summary: 'ok' });
  });
});

describe('specialized agents A04-A08 recipe fixtures', () => {
  const manifest = JSON.parse(readFileSync(resolve(process.cwd(), 'test/fixtures/agents/specialized-agents-a04-a08.json'), 'utf8')) as {
    manifestVersion: number;
    recipes: Recipe[];
  };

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

  it('lists M2 recipes with registered output contracts and aligned ioProfiles', () => {
    expect(manifest.manifestVersion).toBe(1);
    expect(manifest.recipes.map((recipe) => recipe.id)).toEqual(['A04', 'A05', 'A06', 'A07', 'A08']);
    for (const recipe of manifest.recipes) {
      const expected = RECIPE_CONTRACTS[recipe.id]!;
      expect(REGISTERED_OUTPUT_CONTRACTS.some((entry) => entry.id === expected.id && entry.version === expected.version)).toBe(true);
      const profile = AgentIoProfileSchema.parse(recipe.agent.ioProfile);
      expect(profile.outputContract).toEqual(expected);
      expect(recipe.agent.modelPolicy.requirements.outputContract).toEqual(expected);
    }
  });

  it('validates synthetic envelope samples against registry schemas', () => {
    for (const recipe of manifest.recipes) {
      expect(validateRegisteredOutputEnvelope(RECIPE_CONTRACTS[recipe.id]!, ENVELOPE_SAMPLES[recipe.id])).toEqual({ ok: true });
    }
    expect(DocumentSummaryV1Schema.safeParse(ENVELOPE_SAMPLES.A04).success).toBe(true);
    expect(DocumentExtractionV1Schema.safeParse(ENVELOPE_SAMPLES.A05).success).toBe(true);
    expect(TextClassificationV1Schema.safeParse(ENVELOPE_SAMPLES.A06).success).toBe(true);
    expect(TypedDecisionsV1Schema.safeParse(ENVELOPE_SAMPLES.A07).success).toBe(true);
    expect(OptimizationReportV1Schema.safeParse(ENVELOPE_SAMPLES.A08).success).toBe(true);
  });

  it('declares HTTP auth by reference only for tool-backed recipes', () => {
    expect(JSON.stringify(manifest)).not.toMatch(/secret|tokenValue|apiKey|ScaleDown/i);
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
