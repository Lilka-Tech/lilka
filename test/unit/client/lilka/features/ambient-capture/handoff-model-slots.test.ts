import { describe, expect, it } from 'bun:test';
import {
  classifyModelOrigin,
  formatExplicitModelLabel,
  getEligibleModelsForHandoffPiece,
  partitionHandoffVisionModels,
  resolveHandoffSlotState,
  type SlotCatalogModel,
  type SlotProviderInfo,
} from '@/client/lilka/features/ambient-capture/handoff-model-slots';

const MODELS: readonly SlotCatalogModel[] = [
  {
    id: 'm-local-s1',
    name: 'laya-local/laya-multilingual',
    interactionKind: 'choice',
    provider: { id: 'p-laya', name: 'laya-local', billingMode: 'local' },
  },
  {
    id: 'm-remote-llm',
    name: 'gpt-4o',
    interactionKind: 'generative',
    provider: { id: 'p-openai', name: 'openai', billingMode: 'metered' },
  },
  {
    id: 'm-acp-llm',
    name: 'claude-code',
    interactionKind: 'generative',
    provider: { id: 'p-acp', name: 'acp-bridge', billingMode: 'subscription' },
  },
];

const PROVIDERS: readonly SlotProviderInfo[] = [
  { id: 'p-laya', name: 'laya-local', baseUrl: 'http://127.0.0.1:8080/v1', billingMode: 'local' },
  { id: 'p-openai', name: 'openai', baseUrl: 'https://api.openai.com/v1', billingMode: 'metered', hasApiKey: true },
  { id: 'p-acp', name: 'acp-bridge', baseUrl: 'local://acp', billingMode: 'subscription' },
];

describe('handoff-model-slots', () => {
  it('formats explicit provider / model labels without duplicating the provider prefix', () => {
    expect(formatExplicitModelLabel(MODELS[0]!)).toBe('laya-local / laya-multilingual');
    expect(formatExplicitModelLabel(MODELS[1]!)).toBe('openai / gpt-4o');
  });

  it('classifies Local, Remote API, and ACP origins accurately', () => {
    expect(classifyModelOrigin(MODELS[0]!, PROVIDERS[0]!)).toBe('local');
    expect(classifyModelOrigin(MODELS[1]!, PROVIDERS[1]!)).toBe('remote');
    expect(classifyModelOrigin(MODELS[2]!, PROVIDERS[2]!)).toBe('acp');
  });

  it('resolves inherited Console > Models slots explicitly with origin and preflight status', () => {
    const resolved = resolveHandoffSlotState({
      piece: 'decisions',
      rawBinding: 'default',
      globalSlots: { decisions: 'm-local-s1' },
      models: MODELS,
      providers: PROVIDERS,
      preflight: { piece: 'decisions', available: true, modelLabel: 'laya-local/laya-multilingual', latencyMs: 38, reason: null },
    });

    expect(resolved.status).toBe('ready');
    expect(resolved.selectValue).toBe('m-local-s1');
    expect(resolved.origin).toBe('local');
    expect(resolved.inheritedFromConsole).toBe(true);
    expect(resolved.latencyMs).toBe(38);
    expect(resolved.canClear).toBe(true);
  });

  it('surfaces HTTP 429 and missing-model errors cleanly without silent fallback', () => {
    const rateLimited = resolveHandoffSlotState({
      piece: 'llm',
      rawBinding: 'm-remote-llm',
      globalSlots: undefined,
      models: MODELS,
      providers: PROVIDERS,
      preflight: { piece: 'llm', available: false, modelLabel: 'openai/gpt-4o', latencyMs: 120, reason: 'HTTP 429: Too Many Requests' },
    });

    expect(rateLimited.status).toBe('error');
    expect(rateLimited.errorReason).toBe('HTTP 429: Too Many Requests');
    expect(rateLimited.origin).toBe('remote');
    expect(rateLimited.inheritedFromConsole).toBe(false);

    const unavailable = resolveHandoffSlotState({
      piece: 'image',
      rawBinding: 'deleted-model-id',
      globalSlots: undefined,
      models: MODELS,
      providers: PROVIDERS,
      preflight: undefined,
    });

    expect(unavailable.status).toBe('unavailable');
    expect(unavailable.selectValue).toBe('deleted-model-id');
    expect(unavailable.canClear).toBe(true);
  });

  it('distinguishes explicit Disabled from Unconfigured', () => {
    const disabled = resolveHandoffSlotState({
      piece: 'live',
      rawBinding: 'disabled',
      globalSlots: { live: 'm-remote-llm' },
      models: MODELS,
      providers: PROVIDERS,
      preflight: undefined,
    });
    expect(disabled.status).toBe('disabled');
    expect(disabled.selectValue).toBe('disabled');
    expect(disabled.canClear).toBe(false);

    const unconfigured = resolveHandoffSlotState({
      piece: 'live',
      rawBinding: 'default',
      globalSlots: { live: null },
      models: MODELS,
      providers: PROVIDERS,
      preflight: undefined,
    });
    expect(unconfigured.status).toBe('unconfigured');
    expect(unconfigured.selectValue).toBe('');
    expect(unconfigured.canClear).toBe(false);
  });

  it('strictly filters engine piece models and places dedicated VLMs ahead of general multimodal LLMs', () => {
    const noisyCatalog: readonly SlotCatalogModel[] = [
      {
        id: 'm-jev',
        name: 'typesafe/jev-router',
        interactionKind: 'choice',
        inputModalities: ['text', 'image', 'audio', 'video'],
        outputModalities: ['decision:choice', 'decision:noul', 'decision:score'],
        provider: { id: 'p-or', name: 'openrouter' },
      },
      {
        id: 'm-gemini-text',
        name: 'google/gemini-2.5-flash-lite',
        interactionKind: 'generative',
        inputModalities: ['text', 'image', 'audio', 'video'],
        outputModalities: ['text'],
        provider: { id: 'p-or', name: 'openrouter' },
      },
      {
        id: 'm-live',
        name: 'qwen/qwen3.8-omni-flash',
        interactionKind: 'generative',
        inputModalities: ['text', 'image', 'audio', 'video'],
        outputModalities: ['text'],
        pipelineTag: 'any-to-any',
        provider: { id: 'p-or', name: 'openrouter' },
      },
      {
        id: 'm-vl',
        name: 'nvidia/nemotron-3.5-super-vl:free',
        interactionKind: 'generative',
        inputModalities: ['text', 'image', 'video'],
        outputModalities: ['text'],
        provider: { id: 'p-kilo', name: 'kilo-gateway' },
      },
      {
        id: 'm-img-gen',
        name: 'google/gemini-nano-banana-3',
        interactionKind: 'generative',
        inputModalities: ['text', 'image'],
        outputModalities: ['text', 'image'],
        provider: { id: 'p-or', name: 'openrouter' },
      },
      {
        id: 'm-auto',
        name: 'openrouter/auto',
        interactionKind: 'generative',
        inputModalities: ['text', 'image', 'audio', 'video'],
        outputModalities: ['text', 'image'],
        provider: { id: 'p-or', name: 'openrouter' },
      },
      {
        id: 'm-batch',
        name: 'openai/gpt-6.3-astra:batch',
        interactionKind: 'generative',
        inputModalities: ['text', 'image', 'audio'],
        outputModalities: ['text', 'audio'],
        provider: { id: 'p-or', name: 'openrouter' },
      },
      {
        id: 'm-lyria',
        name: 'google/lyria-3-pro-preview',
        interactionKind: 'media',
        inputModalities: ['text', 'image'],
        outputModalities: ['text', 'audio'],
        pipelineTag: 'text-to-audio',
        provider: { id: 'p-or', name: 'openrouter' },
      },
      {
        id: 'm-tts',
        name: 'hexgrad/kokoro-82m:free',
        interactionKind: 'media',
        inputModalities: ['text'],
        outputModalities: ['audio'],
        pipelineTag: 'text-to-speech',
        provider: { id: 'p-vaaya', name: 'vaaya' },
      },
    ];

    expect(getEligibleModelsForHandoffPiece('decisions', noisyCatalog).map((m) => m.id)).toEqual(['m-jev']);
    expect(getEligibleModelsForHandoffPiece('live', noisyCatalog).map((m) => m.id)).toEqual(['m-live']);
    expect(getEligibleModelsForHandoffPiece('voiceTts', noisyCatalog).map((m) => m.id)).toEqual(['m-tts']);
    expect(getEligibleModelsForHandoffPiece('llm', noisyCatalog).map((m) => m.id)).toEqual(['m-vl', 'm-gemini-text', 'm-live']);

    const visionEligible = getEligibleModelsForHandoffPiece('image', noisyCatalog);
    expect(visionEligible.map((m) => m.id)).toEqual(['m-vl', 'm-gemini-text', 'm-live']);

    const partitioned = partitionHandoffVisionModels(visionEligible);
    expect(partitioned.dedicated.map((m) => m.id)).toEqual(['m-vl']);
    expect(partitioned.multimodal.map((m) => m.id)).toEqual(['m-gemini-text', 'm-live']);
  });
});
