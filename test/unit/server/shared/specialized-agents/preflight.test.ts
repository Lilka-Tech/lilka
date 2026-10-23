import { describe, expect, it } from 'bun:test';
import {
  assertSpecializedAgentPreflight,
  evaluateSpecializedAgentPreflight,
  SpecializedAgentPreflightError,
  type SpecializedAgentPreflightInput,
} from '@/server/shared/specialized-agents/preflight';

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

function input(overrides: {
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
    const result = evaluateSpecializedAgentPreflight(input({}));
    expect(result).toMatchObject({ ok: true, status: 'ready', diagnostics: [] });
    expect(result.digest).toMatch(/^[0-9a-f]{64}$/);
  });

  it('blocks a removed engine reference with the legacy error code', () => {
    const result = evaluateSpecializedAgentPreflight(input({ agent: { unavailableEngineCount: 1 } }));
    expect(result.ok).toBe(false);
    expect(result.diagnostics[0]).toMatchObject({ code: 'HOOK_ENGINE_REFERENCE_UNAVAILABLE', path: 'agent.executionSequence', severity: 'error' });
    expect(() => assertSpecializedAgentPreflight(input({ agent: { unavailableEngineCount: 1 } }))).toThrow('HOOK_ENGINE_REFERENCE_UNAVAILABLE');
  });

  it('does not select a model silently when a specialized agent has no sequence', () => {
    const blocked = evaluateSpecializedAgentPreflight(input({ agent: { engineCount: 0 } }));
    expect(codes(blocked)).toContain('ENGINE_SEQUENCE_EMPTY');
    expect(blocked.ok).toBe(false);
    expect(blocked.diagnostics.find((diagnostic) => diagnostic.code === 'ENGINE_SEQUENCE_EMPTY')?.action).toContain('conversation engine');
    // Borrowing the conversation engine is the explicit alternative.
    expect(evaluateSpecializedAgentPreflight(input({ agent: { engineCount: 0 }, consumer: { engineSource: 'conversation' } })).ok).toBe(true);
  });

  it('keeps legacy agents (no ioProfile) executable and reports pending items as warnings only', () => {
    const result = evaluateSpecializedAgentPreflight(input({ agent: { ioProfile: null, engineCount: 0 } }));
    expect(result.ok).toBe(true);
    expect(result.diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.severity])).toEqual([
      ['ENGINE_SEQUENCE_EMPTY', 'warning'],
      ['LEGACY_TEXT_PROFILE', 'warning'],
    ]);
    // Without a contract-bound consumer and without profile there is nothing to report.
    expect(
      evaluateSpecializedAgentPreflight(input({ agent: { ioProfile: undefined }, consumer: { operationKind: undefined, expectedContract: undefined } }))
        .diagnostics,
    ).toEqual([]);
  });

  it('rejects wrong or missing contracts and invalid profiles with field paths', () => {
    const wrong = evaluateSpecializedAgentPreflight(
      input({ agent: { ioProfile: { ...compressionProfile, outputContract: { id: 'document-summary', version: 1 } } } }),
    );
    expect(wrong.diagnostics[0]).toMatchObject({ code: 'CONTRACT_MISMATCH', path: 'ioProfile.outputContract' });
    const newerVersion = evaluateSpecializedAgentPreflight(
      input({ agent: { ioProfile: { ...compressionProfile, outputContract: { id: 'context-compression', version: 2 } } } }),
    );
    expect(codes(newerVersion)).toEqual(['CONTRACT_MISMATCH']);
    const missing = evaluateSpecializedAgentPreflight(input({ agent: { ioProfile: { version: 1 } } }));
    expect(codes(missing)).toEqual(['CONTRACT_MISSING']);
    const invalid = evaluateSpecializedAgentPreflight(input({ agent: { ioProfile: { version: 1, unexpected: true } } }));
    expect(invalid.diagnostics[0]).toMatchObject({ code: 'IO_PROFILE_INVALID', path: 'ioProfile' });
    const badSource = evaluateSpecializedAgentPreflight(
      input({ agent: { ioProfile: { ...compressionProfile, response: { ...compressionProfile.response, source: { kind: 'tool.result' } } } } }),
    );
    expect(badSource.diagnostics[0]).toMatchObject({ code: 'IO_PROFILE_INVALID', path: 'ioProfile.response.source.toolRef' });
  });

  it('requires the tool.result tool to be granted to the agent', () => {
    const missing = evaluateSpecializedAgentPreflight(input({ agent: { ioProfile: httpToolProfile, grantedToolRefs: ['other-tool'] } }));
    expect(missing.diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.path])).toEqual([
      ['TOOL_NOT_GRANTED', 'ioProfile.response.source.toolRef'],
      ['TOOL_NOT_GRANTED', 'ioProfile.integrationRequirements.0.ref'],
    ]);
    expect(evaluateSpecializedAgentPreflight(input({ agent: { ioProfile: httpToolProfile, grantedToolRefs: ['context-compress-http'] } })).ok).toBe(true);
  });

  it('blocks tool-requiring agents on a borrowed compression engine that denies tools', () => {
    const result = evaluateSpecializedAgentPreflight(
      input({ agent: { ioProfile: httpToolProfile, grantedToolRefs: ['context-compress-http'] }, consumer: { engineSource: 'conversation' } }),
    );
    expect(result.ok).toBe(false);
    expect(codes(result)).toEqual(['ENGINE_SOURCE_TOOLS_DENIED']);
    // Non-compression consumers do not run under the compression tool denial.
    const other = evaluateSpecializedAgentPreflight(
      input({
        agent: { ioProfile: httpToolProfile, grantedToolRefs: ['context-compress-http'] },
        consumer: { engineSource: 'conversation', operationKind: 'assembly', expectedContract: undefined },
      }),
    );
    expect(other.ok).toBe(true);
  });

  it('changes the digest when readiness-relevant configuration changes, without network access', () => {
    const base = evaluateSpecializedAgentPreflight(input({})).digest;
    expect(evaluateSpecializedAgentPreflight(input({})).digest).toBe(base);
    expect(evaluateSpecializedAgentPreflight(input({ agent: { engineCount: 2 } })).digest).not.toBe(base);
    expect(evaluateSpecializedAgentPreflight(input({ consumer: { engineSource: 'conversation' } })).digest).not.toBe(base);
    expect(
      evaluateSpecializedAgentPreflight(input({ agent: { ioProfile: { ...compressionProfile, outputContract: { id: 'context-compression', version: 2 } } } }))
        .digest,
    ).not.toBe(base);
    expect(evaluateSpecializedAgentPreflight(input({ agent: { grantedToolRefs: ['b', 'a'] } })).digest).toBe(
      evaluateSpecializedAgentPreflight(input({ agent: { grantedToolRefs: ['a', 'b'] } })).digest,
    );
  });

  it('throws a typed error carrying every diagnostic', () => {
    try {
      assertSpecializedAgentPreflight(input({ agent: { engineCount: 0, unavailableEngineCount: 1 } }));
      throw new Error('expected failure');
    } catch (error) {
      expect(error).toBeInstanceOf(SpecializedAgentPreflightError);
      expect((error as SpecializedAgentPreflightError).result.diagnostics.length).toBe(2);
    }
  });
});
