import { describe, expect, it } from 'bun:test';
import { AgentIoProfileSchema } from '@/server/shared/specialized-agents/agent-io-profile.schema';
import { digestToolInput, mapAssistantResponse, mapToolResultResponse, type ToolResultCandidate } from '@/server/shared/specialized-agents/response-mapping';
import { stableDigest } from '@/server/shared/specialized-agents/stable-digest';

const mapping = { op: 'object', fields: { summary: { op: 'path', path: '/results/compressed_prompt' } } };
const toolProfile = (source: Record<string, unknown> = {}) => ({
  version: 1,
  response: {
    source: { kind: 'tool.result', toolRef: 'context-compress-http', match: 'same-run-and-input-digest', ambiguity: 'reject', ...source },
    decode: 'json',
    data: mapping,
  },
});
const inputDigest = digestToolInput({ text: 'long document' });
const result = (overrides: Partial<ToolResultCandidate> = {}): ToolResultCandidate => ({
  toolRef: 'context-compress-http',
  callId: 'call-1',
  runId: 'run-1',
  inputDigest,
  status: 'success',
  output: { results: { compressed_prompt: 'short' } },
  ...overrides,
});

describe('agent io profile schema', () => {
  it('requires a toolRef for tool.result and rejects tool fields on assistant.content', () => {
    expect(AgentIoProfileSchema.safeParse(toolProfile()).success).toBe(true);
    expect(AgentIoProfileSchema.safeParse(toolProfile({ toolRef: undefined })).success).toBe(false);
    expect(AgentIoProfileSchema.safeParse({ version: 1, response: { source: { kind: 'assistant.content', toolRef: 'x' }, data: mapping } }).success).toBe(
      false,
    );
    expect(AgentIoProfileSchema.safeParse(toolProfile({ ambiguity: 'last' })).success).toBe(false);
    expect(AgentIoProfileSchema.safeParse({ version: 1, integrationRequirements: [{ kind: 'tool', ref: 't', apiKey: 'secret' }] }).success).toBe(false);
  });
});

describe('tool.result response mapping (same-run matching)', () => {
  it('maps the single eligible successful result and keeps provenance', () => {
    const mapped = mapToolResultResponse(toolProfile(), [result()], { runId: 'run-1', inputDigest });
    expect(mapped.data).toEqual({ summary: 'short' });
    expect(mapped.provenance).toMatchObject({ source: 'tool.result', toolRef: 'context-compress-http', callId: 'call-1', runId: 'run-1', inputDigest });
    expect(mapped.provenance.outputDigest).toBe(stableDigest(result().output));
  });

  it('accepts a JSON string output', () => {
    const mapped = mapToolResultResponse(toolProfile(), [result({ output: JSON.stringify({ results: { compressed_prompt: 'from text' } }) })], {
      runId: 'run-1',
      inputDigest,
    });
    expect(mapped.data).toEqual({ summary: 'from text' });
  });

  it('ignores results from other runs, other tools, failed calls and other inputs', () => {
    const others = [
      result({ runId: 'run-2', callId: 'c2' }),
      result({ toolRef: 'other', callId: 'c3' }),
      result({ status: 'error', callId: 'c4' }),
      result({ inputDigest: digestToolInput({ text: 'different' }), callId: 'c5' }),
    ];
    expect(() => mapToolResultResponse(toolProfile(), others, { runId: 'run-1', inputDigest })).toThrow('RESPONSE_MAPPING_TOOL_RESULT_NOT_FOUND');
    expect(mapToolResultResponse(toolProfile(), [...others, result()], { runId: 'run-1', inputDigest }).provenance.callId).toBe('call-1');
  });

  it('rejects ambiguity instead of picking the last result', () => {
    expect(() => mapToolResultResponse(toolProfile(), [result(), result({ callId: 'call-2' })], { runId: 'run-1', inputDigest })).toThrow(
      'RESPONSE_MAPPING_TOOL_RESULT_AMBIGUOUS',
    );
  });

  it('requires the input digest only for same-run-and-input-digest and supports same-run', () => {
    expect(() => mapToolResultResponse(toolProfile(), [result()], { runId: 'run-1' })).toThrow('RESPONSE_MAPPING_INPUT_DIGEST_REQUIRED');
    const sameRun = toolProfile({ match: 'same-run' });
    expect(mapToolResultResponse(sameRun, [result({ inputDigest: undefined })], { runId: 'run-1' }).data).toEqual({ summary: 'short' });
  });

  it('fails on invalid mapping results, non-JSON output, wrong source kind and invalid profile', () => {
    expect(() => mapToolResultResponse(toolProfile(), [result({ output: 'not json' })], { runId: 'run-1', inputDigest })).toThrow(
      'RESPONSE_MAPPING_TOOL_RESULT_NOT_JSON',
    );
    const scalar = {
      version: 1,
      response: {
        source: { kind: 'tool.result', toolRef: 'context-compress-http', match: 'same-run' },
        decode: 'json',
        data: { op: 'path', path: '/results/compressed_prompt' },
      },
    };
    expect(() => mapToolResultResponse(scalar, [result()], { runId: 'run-1' })).toThrow('RESPONSE_MAPPING_RESULT_INVALID');
    const assistant = { version: 1, response: { source: { kind: 'assistant.content' }, data: mapping } };
    expect(() => mapToolResultResponse(assistant, [result()], { runId: 'run-1', inputDigest })).toThrow('RESPONSE_MAPPING_SOURCE_UNSUPPORTED');
    expect(() => mapToolResultResponse({ version: 1 }, [result()], { runId: 'run-1', inputDigest })).toThrow('RESPONSE_MAPPING_PROFILE_INVALID');
    // assistant mapper still refuses tool sources
    expect(() => mapAssistantResponse(toolProfile(), '{}')).toThrow('RESPONSE_MAPPING_SOURCE_UNSUPPORTED');
  });
});

describe('stableDigest', () => {
  it('ignores key order and undefined properties', () => {
    expect(stableDigest({ a: 1, b: { c: 2, d: undefined } })).toBe(stableDigest({ b: { c: 2 }, a: 1 }));
    expect(stableDigest({ a: 1 })).not.toBe(stableDigest({ a: 2 }));
  });
});
