import { describe, expect, it } from 'bun:test';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { PortableAgentCodec, type PortableAgentDocument } from '@/server/shared/portable/portable-resource.codecs';
import { PORTABLE_AGENT_SCHEMA_VERSION, PortableAgentConfigSchema, PortableAgentMetadataSchema } from '@/server/shared/portable/portable-resource.schemas';

const baseConfig = {
  backendRequirements: [] as string[],
  modelRequirements: ['model:primary'],
  skillRefs: [] as string[],
  mcpRefs: [] as string[],
  toolRefs: [] as string[],
  skillUseMode: 'none',
  mcpUseMode: 'none',
  toolUseMode: 'none',
  toolExecutionMode: 'require-approval',
  executionSequence: [] as unknown[],
  generation: {},
};

function v1Document(): PortableAgentDocument {
  return {
    metadata: {
      id: 'legacy-agent',
      name: 'Legacy agent',
      description: '',
      'lilka-schema': 1,
      enabled: true,
    },
    systemPrompt: 'Legacy behavior, predates System 1.',
    config: {
      ...baseConfig,
      decisionModelRef: null,
      decisionMode: 'none',
      decisionPolicy: null,
    },
  };
}

describe('portable agent config v2 (System 1 decision fields)', () => {
  it('exposes lilka-schema 2 as the current portable agent schema version', () => {
    expect(PORTABLE_AGENT_SCHEMA_VERSION).toBe(2);
  });

  it('accepts both v1 (lilka-schema: 1) and v2 (lilka-schema: 2) agent metadata', () => {
    expect(
      PortableAgentMetadataSchema.parse({
        id: 'a',
        name: 'A',
        'lilka-schema': 1,
      })['lilka-schema'],
    ).toBe(1);
    expect(
      PortableAgentMetadataSchema.parse({
        id: 'a',
        name: 'A',
        'lilka-schema': 2,
      })['lilka-schema'],
    ).toBe(2);
  });

  it('defaults decision fields to "none" when absent from a v1 config payload (import never assigns a Jev/decision backend)', () => {
    const parsed = PortableAgentConfigSchema.parse(baseConfig);
    expect(parsed.decisionModelRef).toBeNull();
    expect(parsed.decisionMode).toBe('none');
    expect(parsed.decisionPolicy).toBeNull();
  });

  it('round-trips a legacy v1 agent document through the Markdown codec, preserving the none default', () => {
    const value = v1Document();
    const markdown = PortableAgentCodec.serialize(value);
    const parsed = PortableAgentCodec.parse(markdown);
    expect(parsed).toEqual(value);
    expect(parsed.config.decisionMode).toBe('none');
    expect(parsed.config.decisionModelRef).toBeNull();
  });

  it('round-trips a v2 agent document carrying a configured decision model, mode, and policy', () => {
    const value: PortableAgentDocument = {
      metadata: {
        id: 'triage-agent',
        name: 'Triage agent',
        description: 'Routes incidents',
        'lilka-schema': 2,
        enabled: true,
      },
      systemPrompt: 'Route incidents using the fast decision model when confident.',
      config: {
        ...baseConfig,
        decisionModelRef: 'decision-model:triage-router',
        decisionMode: 'authority',
        decisionPolicy: { minConfidence: 0.85, domains: ['tool_routing'] },
      },
    };
    const markdown = PortableAgentCodec.serialize(value);
    const parsed = PortableAgentCodec.parse(markdown);
    expect(parsed).toEqual(value);
    expect(parsed.config.decisionMode).toBe('authority');
    expect(parsed.config.decisionModelRef).toBe('decision-model:triage-router');
    expect(parsed.config.decisionPolicy).toEqual({
      minConfidence: 0.85,
      domains: ['tool_routing'],
    });
  });

  it('rejects a malformed decisionModelRef that does not follow the "kind:id" portable reference shape', () => {
    expect(() =>
      PortableAgentConfigSchema.parse({
        ...baseConfig,
        decisionModelRef: 'not-a-reference',
        decisionMode: 'shadow',
        decisionPolicy: null,
      }),
    ).toThrow();
  });

  it('keeps decisionMode in shadow without requiring a policy (policy stays optional/null)', () => {
    const parsed = PortableAgentConfigSchema.parse({
      ...baseConfig,
      decisionModelRef: 'decision-model:shadow-only',
      decisionMode: 'shadow',
      decisionPolicy: null,
    });
    expect(parsed.decisionMode).toBe('shadow');
    expect(parsed.decisionPolicy).toBeNull();
  });
});

it.each(Object.values(ExecutionStrategy))('preserves %s through portable Markdown (CRP-17)', (executionStrategy) => {
  const document = v1Document();
  const value = { ...document, config: { ...document.config, executionStrategy } };
  expect(PortableAgentCodec.parse(PortableAgentCodec.serialize(value)).config.executionStrategy).toBe(executionStrategy);
});

it('rejects unknown portable execution strategies while preserving legacy absence (CRP-17)', () => {
  expect(PortableAgentConfigSchema.safeParse({ ...baseConfig, executionStrategy: 'invented' }).success).toBe(false);
  expect(PortableAgentConfigSchema.parse(baseConfig).executionStrategy).toBeUndefined();
});
