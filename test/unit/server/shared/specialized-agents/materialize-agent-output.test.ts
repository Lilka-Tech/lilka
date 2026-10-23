import { describe, expect, it } from 'bun:test';
import { CONTEXT_COMPRESSOR_IO_PROFILE_V1 } from '@/server/lilka/agents/outbound/seed/context-compressor-agent.seed';
import { materializeSpecializedAssistantOutput, materializeSpecializedRunOutput } from '@/server/shared/specialized-agents/materialize-agent-output';

describe('materializeSpecializedAssistantOutput', () => {
  it('wraps mapped compression summaries into the v1 envelope', () => {
    const raw = JSON.stringify({ summary: 'Preserved facts and pending work.' });
    const materialized = materializeSpecializedAssistantOutput(CONTEXT_COMPRESSOR_IO_PROFILE_V1, raw);
    expect(JSON.parse(materialized)).toEqual({
      kind: 'context-compression/v1',
      summary: 'Preserved facts and pending work.',
    });
  });

  it('returns assistant text unchanged when no ioProfile is configured', () => {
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
