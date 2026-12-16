import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CONTEXT_COMPRESSOR_IO_PROFILE_V1 } from '@/server/shared/constants/context-compressor.constants';
import { materializeSpecializedAssistantOutput, materializeSpecializedRunOutput } from '@/server/shared/specialized-agents/materialize-agent-output';
import { acceptSpecializedOutputForConsumer } from '@/server/shared/specialized-agents/specialized-output-consumer';
import { applySpecializedMaterializationToGeneration } from '@/server/shared/specialized-agents/specialized-run-materialization';

const a04Fixture = JSON.parse(readFileSync(resolve('test/fixtures/agents/specialized-agents-a04-a08.json'), 'utf8')) as {
  recipes: Array<{ id: string; agent: { ioProfile: unknown } }>;
};

const ENVELOPE_SAMPLES: Record<string, unknown> = {
  A04: { kind: 'document-summary/v1', summary: 'Resumo sintético para fixture.', sourceReferences: [{ kind: 'artifact', ref: 'fixture://doc/synthetic-001' }] },
  A05: { kind: 'document-extraction/v1', fields: { title: 'Contrato' }, evidence: [{ field: 'title', sourceRef: 'fixture://doc/synthetic-001' }] },
  A06: { kind: 'text-classification/v1', mode: 'multi', labels: [{ id: 'urgente', selected: true }] },
  A07: { kind: 'typed-decisions/v1', answers: [{ questionId: 'next_action', type: 'choice', value: 'investigate' }] },
  A08: { kind: 'optimization-report/v1', findings: ['Finding'], proposals: ['Proposal'] },
};

describe('materializeSpecializedAssistantOutput & materializeSpecializedRunOutput', () => {
  it('wraps mapped compression summaries into the v1 envelope and preserves legacy text without ioProfile', () => {
    const raw = JSON.stringify({ summary: 'Preserved facts and pending work.' });
    const materialized = materializeSpecializedAssistantOutput(CONTEXT_COMPRESSOR_IO_PROFILE_V1, raw);
    expect(JSON.parse(materialized)).toEqual({
      kind: 'context-compression/v1',
      summary: 'Preserved facts and pending work.',
    });
    expect(materializeSpecializedAssistantOutput(undefined, 'legacy summary')).toBe('legacy summary');
  });

  it('materializes document-summary envelopes on main runs (P01-T02)', () => {
    const profile = {
      version: 1,
      outputContract: { id: 'document-summary', version: 1 },
      response: { source: { kind: 'assistant.content' }, decode: 'json', data: { op: 'path', path: '/' } },
    } as const;
    const wire = materializeSpecializedRunOutput(profile, {
      assistantText: JSON.stringify({ summary: 'Short doc summary.', sourceReferences: [] }),
      runId: 'run-doc',
    });
    expect(JSON.parse(wire)).toMatchObject({ kind: 'document-summary/v1', summary: 'Short doc summary.' });
  });
});

describe('acceptSpecializedOutputForConsumer', () => {
  it('accepts a materialized compression envelope and every A04-A08 fixture sample envelope', () => {
    const wire = materializeSpecializedRunOutput(CONTEXT_COMPRESSOR_IO_PROFILE_V1, {
      assistantText: JSON.stringify({ summary: 'Facts retained.' }),
      runId: 'run-1',
    });
    const accepted = acceptSpecializedOutputForConsumer(CONTEXT_COMPRESSOR_IO_PROFILE_V1, wire);
    expect(accepted.ok).toBe(true);
    if (accepted.ok) expect(accepted.envelope.kind).toBe('context-compression/v1');

    for (const recipe of a04Fixture.recipes) {
      const sample = ENVELOPE_SAMPLES[recipe.id];
      const result = acceptSpecializedOutputForConsumer(recipe.agent.ioProfile, JSON.stringify(sample));
      expect(result.ok, recipe.id).toBe(true);
    }
  });

  it('rejects malformed wire output', () => {
    const accepted = acceptSpecializedOutputForConsumer(CONTEXT_COMPRESSOR_IO_PROFILE_V1, 'not-json');
    expect(accepted.ok).toBe(false);
    if (!accepted.ok) expect(accepted.code).toBe('SPECIALIZED_CONSUMER_NOT_JSON');
  });
});

describe('applySpecializedMaterializationToGeneration', () => {
  it('skips child hook runs and materializes main conversation output', () => {
    const compressionProfile = {
      version: 1,
      outputContract: { id: 'context-compression', version: 1 },
      response: { source: { kind: 'assistant.content' }, decode: 'json', data: { op: 'path', path: '/' } },
    } as const;
    const raw = JSON.stringify({ summary: 'Facts retained.' });
    const generation = { text: raw, streamParts: [{ type: 'text-delta' as const, text: raw }] };

    applySpecializedMaterializationToGeneration({
      ioProfile: compressionProfile,
      lifecycleTrigger: 'child',
      generationRunId: 'run-child',
      userPrompt: 'prompt',
      generation,
    });
    expect(generation.text).toBe(raw);

    applySpecializedMaterializationToGeneration({
      ioProfile: compressionProfile,
      generationRunId: 'run-main',
      userPrompt: 'prompt',
      generation,
    });
    expect(JSON.parse(generation.text).kind).toBe('context-compression/v1');
  });
});
