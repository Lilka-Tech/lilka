import { describe, expect, it } from 'bun:test';
import {
  CONTEXT_COMPRESSION_CONTRACT_V1,
  CONTEXT_COMPRESSION_SUMMARY_MAX_CHARS,
  decodeCompressionHookPayload,
  encodeCompressionPayload,
  parseCompressionAgentOutput,
  validateContextCompressionSummary,
} from '@/server/shared/specialized-agents/context-compression.contract';

describe('context-compression contract', () => {
  it('round-trips legacy compression-result payloads', () => {
    const encoded = encodeCompressionPayload('  kept summary  ');
    expect(JSON.parse(encoded)).toEqual({ kind: 'compression-result', summary: 'kept summary' });
    expect(decodeCompressionHookPayload(encoded)).toEqual({ summary: 'kept summary' });
  });

  it('accepts v1 envelopes and rejects malformed or unknown kinds', () => {
    const valid = JSON.stringify({ kind: CONTEXT_COMPRESSION_CONTRACT_V1, summary: 'v1 summary' });
    expect(parseCompressionAgentOutput(valid)).toMatchObject({ ok: true, summary: 'v1 summary', contract: CONTEXT_COMPRESSION_CONTRACT_V1 });
    expect(parseCompressionAgentOutput(JSON.stringify({ kind: 'context-compression/v1', summary: '' }))).toMatchObject({ ok: false, code: 'V1_MALFORMED' });
    expect(parseCompressionAgentOutput(JSON.stringify({ kind: 'other-contract/v9', summary: 'nope' }))).toMatchObject({ ok: false, code: 'V1_UNKNOWN_KIND' });
  });

  it('treats plain assistant text as legacy when JSON is not a compression envelope', () => {
    expect(parseCompressionAgentOutput('Plain legacy summary')).toMatchObject({ ok: true, contract: 'legacy-text', summary: 'Plain legacy summary' });
    expect(parseCompressionAgentOutput('   ')).toMatchObject({ ok: false, code: 'OUTPUT_EMPTY' });
    expect(parseCompressionAgentOutput('{not json')).toMatchObject({ ok: true, contract: 'legacy-text' });
  });

  it('enforces size and ratio gates without treating non-empty garbage as valid v1', () => {
    const oversized = 'x'.repeat(CONTEXT_COMPRESSION_SUMMARY_MAX_CHARS + 1);
    expect(validateContextCompressionSummary(oversized)).toMatchObject({ ok: false, code: 'OUTPUT_TOO_LARGE' });
    expect(validateContextCompressionSummary('too long for ratio', { sourceTextChars: 10, maxOutputRatio: 0.5 })).toMatchObject({
      ok: false,
      code: 'OUTPUT_RATIO_EXCEEDED',
    });
    expect(validateContextCompressionSummary('ok', { sourceTextChars: 100 })).toMatchObject({ ok: true, summary: 'ok' });
  });

  it('rejects truncated v1 metadata', () => {
    const parsed = parseCompressionAgentOutput(
      JSON.stringify({ kind: CONTEXT_COMPRESSION_CONTRACT_V1, summary: 'done', meta: { truncated: true } }),
    );
    expect(parsed).toMatchObject({ ok: false, code: 'V1_MALFORMED' });
  });
});
