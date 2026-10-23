import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CONTEXT_COMPRESSOR_IO_PROFILE_V1 } from '@/server/lilka/agents/outbound/seed/context-compressor-agent.seed';
import { materializeSpecializedRunOutput } from '@/server/shared/specialized-agents/materialize-agent-output';
import { acceptSpecializedOutputForConsumer } from '@/server/shared/specialized-agents/specialized-output-consumer';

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

describe('acceptSpecializedOutputForConsumer', () => {
  it('accepts a materialized compression envelope for the consumer gate', () => {
    const wire = materializeSpecializedRunOutput(CONTEXT_COMPRESSOR_IO_PROFILE_V1, {
      assistantText: JSON.stringify({ summary: 'Facts retained.' }),
      runId: 'run-1',
    });
    const accepted = acceptSpecializedOutputForConsumer(CONTEXT_COMPRESSOR_IO_PROFILE_V1, wire);
    expect(accepted.ok).toBe(true);
    if (accepted.ok) expect(accepted.envelope.kind).toBe('context-compression/v1');
  });

  it('accepts every A04–A08 fixture sample envelope', () => {
    for (const recipe of a04Fixture.recipes) {
      const sample = ENVELOPE_SAMPLES[recipe.id];
      const accepted = acceptSpecializedOutputForConsumer(recipe.agent.ioProfile, JSON.stringify(sample));
      expect(accepted.ok, recipe.id).toBe(true);
    }
  });

  it('rejects malformed wire output', () => {
    const accepted = acceptSpecializedOutputForConsumer(CONTEXT_COMPRESSOR_IO_PROFILE_V1, 'not-json');
    expect(accepted.ok).toBe(false);
    if (!accepted.ok) expect(accepted.code).toBe('SPECIALIZED_CONSUMER_NOT_JSON');
  });
});
