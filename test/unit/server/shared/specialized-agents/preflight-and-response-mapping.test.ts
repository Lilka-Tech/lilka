import { describe, expect, it } from 'bun:test';
import { AgentIoProfileSchema } from '@/server/shared/specialized-agents/agent-io-profile.schema';
import {
  assertSpecializedAgentPreflight,
  evaluateSpecializedAgentPreflight,
  SpecializedAgentPreflightError,
  type SpecializedAgentPreflightInput,
} from '@/server/shared/specialized-agents/preflight';
import { digestToolInput, mapAssistantResponse, mapToolResultResponse, type ToolResultCandidate } from '@/server/shared/specialized-agents/response-mapping';
import { stableDigest } from '@/server/shared/specialized-agents/stable-digest';

const compressionProfile = {
  version: 1,
  outputContract: { id: 'context-compression', version: 1 },
  response: { source: { kind: 'assistant.content' }, decode: 'json', data: { op: 'object', fields: { summary: { op: 'path', path: '/summary' } } } },
};

const httpToolProfile = {
  version: 1,
  outputContract: { id: 'context-compression', version: 1 },
  response: {
    source: { kind: 'tool.result', toolRef: 'context-compress-http', match: 'same-run-and-input-digest', ambiguity: 'reject' },
    decode: 'json',
    data: { op: 'object', fields: { summary: { op: 'path', path: '/results/compressed_prompt' } } },
  },
  integrationRequirements: [{ kind: 'tool', ref: 'context-compress-http' }],
};

function preflightInput(overrides: {
  agent?: Partial<SpecializedAgentPreflightInput['agent']>;
  consumer?: Partial<SpecializedAgentPreflightInput['consumer']>;
}): SpecializedAgentPreflightInput {
  return {
    agent: { id: 'agent-1', ioProfile: compressionProfile, engineCount: 1, unavailableEngineCount: 0, grantedToolRefs: [], ...overrides.agent },
    consumer: {
      engineSource: 'agent',
      operationKind: 'compression',
      expectedContract: { id: 'context-compression', version: 1 },
      ...overrides.consumer,
    },
  };
}

const codes = (result: ReturnType<typeof evaluateSpecializedAgentPreflight>) => result.diagnostics.map((diagnostic) => diagnostic.code);

describe('specialized agent preflight', () => {
  it('is ready for a matching profile with a configured engine', () => {
    const result = evaluateSpecializedAgentPreflight(preflightInput({}));
    expect(result).toMatchObject({ ok: true, status: 'ready', diagnostics: [] });
    expect(result.digest).toMatch(/^[0-9a-f]{64}$/);
  });

  it('blocks a removed engine reference with the legacy error code', () => {
    const result = evaluateSpecializedAgentPreflight(preflightInput({ agent: { unavailableEngineCount: 1 } }));
    expect(result.ok).toBe(false);
    expect(result.diagnostics[0]).toMatchObject({ code: 'HOOK_ENGINE_REFERENCE_UNAVAILABLE', path: 'agent.executionSequence', severity: 'error' });
    expect(() => assertSpecializedAgentPreflight(preflightInput({ agent: { unavailableEngineCount: 1 } }))).toThrow('HOOK_ENGINE_REFERENCE_UNAVAILABLE');
  });

  it('does not select a model silently when a specialized agent has no sequence', () => {
    const blocked = evaluateSpecializedAgentPreflight(preflightInput({ agent: { engineCount: 0 } }));
    expect(codes(blocked)).toContain('ENGINE_SEQUENCE_EMPTY');
    expect(blocked.ok).toBe(false);
    expect(blocked.diagnostics.find((diagnostic) => diagnostic.code === 'ENGINE_SEQUENCE_EMPTY')?.action).toContain('conversation engine');
    expect(evaluateSpecializedAgentPreflight(preflightInput({ agent: { engineCount: 0 }, consumer: { engineSource: 'conversation' } })).ok).toBe(true);
  });

  it('keeps legacy agents (no ioProfile) executable and reports pending items as warnings only', () => {
    const result = evaluateSpecializedAgentPreflight(preflightInput({ agent: { ioProfile: null, engineCount: 0 } }));
    expect(result.ok).toBe(true);
    expect(result.diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.severity])).toEqual([
      ['ENGINE_SEQUENCE_EMPTY', 'warning'],
      ['LEGACY_TEXT_PROFILE', 'warning'],
    ]);
    expect(
      evaluateSpecializedAgentPreflight(
        preflightInput({ agent: { ioProfile: undefined }, consumer: { operationKind: undefined, expectedContract: undefined } }),
      ).diagnostics,
    ).toEqual([]);
  });

  it('rejects wrong or missing contracts and invalid profiles with field paths', () => {
    const wrong = evaluateSpecializedAgentPreflight(
      preflightInput({ agent: { ioProfile: { ...compressionProfile, outputContract: { id: 'document-summary', version: 1 } } } }),
    );
    expect(wrong.diagnostics[0]).toMatchObject({ code: 'CONTRACT_MISMATCH', path: 'ioProfile.outputContract' });
    const newerVersion = evaluateSpecializedAgentPreflight(
      preflightInput({ agent: { ioProfile: { ...compressionProfile, outputContract: { id: 'context-compression', version: 2 } } } }),
    );
    expect(codes(newerVersion)).toEqual(['CONTRACT_MISMATCH']);
    const missing = evaluateSpecializedAgentPreflight(preflightInput({ agent: { ioProfile: { version: 1 } } }));
    expect(codes(missing)).toEqual(['CONTRACT_MISSING']);
    const invalid = evaluateSpecializedAgentPreflight(preflightInput({ agent: { ioProfile: { version: 1, unexpected: true } } }));
    expect(invalid.diagnostics[0]).toMatchObject({ code: 'IO_PROFILE_INVALID', path: 'ioProfile' });
    const badSource = evaluateSpecializedAgentPreflight(
      preflightInput({ agent: { ioProfile: { ...compressionProfile, response: { ...compressionProfile.response, source: { kind: 'tool.result' } } } } }),
    );
    expect(badSource.diagnostics[0]).toMatchObject({ code: 'IO_PROFILE_INVALID', path: 'ioProfile.response.source.toolRef' });
  });

  it('requires tool grants and blocks tool-requiring agents on borrowed compression engines', () => {
    const missing = evaluateSpecializedAgentPreflight(preflightInput({ agent: { ioProfile: httpToolProfile, grantedToolRefs: ['other-tool'] } }));
    expect(missing.diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.path])).toEqual([
      ['TOOL_NOT_GRANTED', 'ioProfile.response.source.toolRef'],
      ['TOOL_NOT_GRANTED', 'ioProfile.integrationRequirements.0.ref'],
    ]);
    expect(evaluateSpecializedAgentPreflight(preflightInput({ agent: { ioProfile: httpToolProfile, grantedToolRefs: ['context-compress-http'] } })).ok).toBe(
      true,
    );

    const borrowed = evaluateSpecializedAgentPreflight(
      preflightInput({ agent: { ioProfile: httpToolProfile, grantedToolRefs: ['context-compress-http'] }, consumer: { engineSource: 'conversation' } }),
    );
    expect(borrowed.ok).toBe(false);
    expect(codes(borrowed)).toEqual(['ENGINE_SOURCE_TOOLS_DENIED']);
    expect(
      evaluateSpecializedAgentPreflight(
        preflightInput({
          agent: { ioProfile: httpToolProfile, grantedToolRefs: ['context-compress-http'] },
          consumer: { engineSource: 'conversation', operationKind: 'assembly', expectedContract: undefined },
        }),
      ).ok,
    ).toBe(true);
  });

  it('changes the digest when readiness-relevant configuration changes and throws a typed error carrying every diagnostic', () => {
    const base = evaluateSpecializedAgentPreflight(preflightInput({})).digest;
    expect(evaluateSpecializedAgentPreflight(preflightInput({})).digest).toBe(base);
    expect(evaluateSpecializedAgentPreflight(preflightInput({ agent: { engineCount: 2 } })).digest).not.toBe(base);
    expect(evaluateSpecializedAgentPreflight(preflightInput({ consumer: { engineSource: 'conversation' } })).digest).not.toBe(base);
    expect(
      evaluateSpecializedAgentPreflight(
        preflightInput({ agent: { ioProfile: { ...compressionProfile, outputContract: { id: 'context-compression', version: 2 } } } }),
      ).digest,
    ).not.toBe(base);
    expect(evaluateSpecializedAgentPreflight(preflightInput({ agent: { grantedToolRefs: ['b', 'a'] } })).digest).toBe(
      evaluateSpecializedAgentPreflight(preflightInput({ agent: { grantedToolRefs: ['a', 'b'] } })).digest,
    );

    try {
      assertSpecializedAgentPreflight(preflightInput({ agent: { engineCount: 0, unavailableEngineCount: 1 } }));
      throw new Error('expected failure');
    } catch (error) {
      expect(error).toBeInstanceOf(SpecializedAgentPreflightError);
      expect((error as SpecializedAgentPreflightError).result.diagnostics.length).toBe(2);
    }
  });
});

describe('agent io profile schema, response mapping & stableDigest', () => {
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
  const candidate = (overrides: Partial<ToolResultCandidate> = {}): ToolResultCandidate => ({
    toolRef: 'context-compress-http',
    callId: 'call-1',
    runId: 'run-1',
    inputDigest,
    status: 'success',
    output: { results: { compressed_prompt: 'short' } },
    ...overrides,
  });

  it('requires a toolRef for tool.result and rejects tool fields on assistant.content', () => {
    expect(AgentIoProfileSchema.safeParse(toolProfile()).success).toBe(true);
    expect(AgentIoProfileSchema.safeParse(toolProfile({ toolRef: undefined })).success).toBe(false);
    expect(AgentIoProfileSchema.safeParse({ version: 1, response: { source: { kind: 'assistant.content', toolRef: 'x' }, data: mapping } }).success).toBe(
      false,
    );
    expect(AgentIoProfileSchema.safeParse(toolProfile({ ambiguity: 'last' })).success).toBe(false);
    expect(AgentIoProfileSchema.safeParse({ version: 1, integrationRequirements: [{ kind: 'tool', ref: 't', apiKey: 'secret' }] }).success).toBe(false);
  });

  it('maps eligible tool results, handles JSON strings, filters irrelevant runs, and rejects ambiguity', () => {
    const mapped = mapToolResultResponse(toolProfile(), [candidate()], { runId: 'run-1', inputDigest });
    expect(mapped.data).toEqual({ summary: 'short' });
    expect(mapped.provenance).toMatchObject({ source: 'tool.result', toolRef: 'context-compress-http', callId: 'call-1', runId: 'run-1', inputDigest });
    expect(mapped.provenance.outputDigest).toBe(stableDigest(candidate().output));

    const fromText = mapToolResultResponse(toolProfile(), [candidate({ output: JSON.stringify({ results: { compressed_prompt: 'from text' } }) })], {
      runId: 'run-1',
      inputDigest,
    });
    expect(fromText.data).toEqual({ summary: 'from text' });

    const others = [
      candidate({ runId: 'run-2', callId: 'c2' }),
      candidate({ toolRef: 'other', callId: 'c3' }),
      candidate({ status: 'error', callId: 'c4' }),
      candidate({ inputDigest: digestToolInput({ text: 'different' }), callId: 'c5' }),
    ];
    expect(() => mapToolResultResponse(toolProfile(), others, { runId: 'run-1', inputDigest })).toThrow('RESPONSE_MAPPING_TOOL_RESULT_NOT_FOUND');
    expect(mapToolResultResponse(toolProfile(), [...others, candidate()], { runId: 'run-1', inputDigest }).provenance.callId).toBe('call-1');
    expect(() => mapToolResultResponse(toolProfile(), [candidate(), candidate({ callId: 'call-2' })], { runId: 'run-1', inputDigest })).toThrow(
      'RESPONSE_MAPPING_TOOL_RESULT_AMBIGUOUS',
    );
  });

  it('validates input digest requirements, invalid outputs, unsupported sources, and stableDigest', () => {
    expect(() => mapToolResultResponse(toolProfile(), [candidate()], { runId: 'run-1' })).toThrow('RESPONSE_MAPPING_INPUT_DIGEST_REQUIRED');
    expect(mapToolResultResponse(toolProfile({ match: 'same-run' }), [candidate({ inputDigest: undefined })], { runId: 'run-1' }).data).toEqual({
      summary: 'short',
    });
    expect(() => mapToolResultResponse(toolProfile(), [candidate({ output: 'not json' })], { runId: 'run-1', inputDigest })).toThrow(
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
    expect(() => mapToolResultResponse(scalar, [candidate()], { runId: 'run-1' })).toThrow('RESPONSE_MAPPING_RESULT_INVALID');
    const assistant = { version: 1, response: { source: { kind: 'assistant.content' }, data: mapping } };
    expect(() => mapToolResultResponse(assistant, [candidate()], { runId: 'run-1', inputDigest })).toThrow('RESPONSE_MAPPING_SOURCE_UNSUPPORTED');
    expect(() => mapToolResultResponse({ version: 1 }, [candidate()], { runId: 'run-1', inputDigest })).toThrow('RESPONSE_MAPPING_PROFILE_INVALID');
    expect(() => mapAssistantResponse(toolProfile(), '{}')).toThrow('RESPONSE_MAPPING_SOURCE_UNSUPPORTED');

    expect(stableDigest({ a: 1, b: { c: 2, d: undefined } })).toBe(stableDigest({ b: { c: 2 }, a: 1 }));
    expect(stableDigest({ a: 1 })).not.toBe(stableDigest({ a: 2 }));
  });
});
