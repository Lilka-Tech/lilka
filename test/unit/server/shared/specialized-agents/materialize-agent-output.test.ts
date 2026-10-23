import { describe, expect, it } from 'bun:test';
import { CONTEXT_COMPRESSOR_IO_PROFILE_V1 } from '@/server/lilka/agents/outbound/seed/context-compressor-agent.seed';
import { materializeSpecializedAssistantOutput } from '@/server/shared/specialized-agents/materialize-agent-output';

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
});
