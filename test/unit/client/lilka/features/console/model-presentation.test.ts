import { describe, expect, it } from 'bun:test';
import {
  countPendingMetadata,
  formatContextWindow,
  formatModelPipelineSummary,
  groupModelsWithinProvider,
  isExperimentalModelName,
  isSubscriptionModel,
  modelMetadataBadge,
  modelMetadataStatus,
  modelPipelineTaskChips,
  modelSearchableCapabilitiesText,
  providerDisplayName,
} from '@/client/lilka/features/console/modelPresentation';

describe('modelPresentation', () => {
  it('classifies metadata completeness', () => {
    expect(modelMetadataStatus({ id: '1', name: 'gpt-4o', openRouterId: 'openai/gpt-4o' })).toBe('enriched');
    expect(modelMetadataStatus({ id: '2', name: 'local', contextWindow: 8192 })).toBe('partial');
    expect(modelMetadataStatus({ id: '3', name: 'raw-model' })).toBe('pending');
    expect(modelMetadataBadge('pending').label).toBe('Pending metadata');
  });

  it('avoids repeating missing context text', () => {
    expect(formatContextWindow(null)).toBeNull();
    expect(formatContextWindow(128_000)).toBe('128,000 tokens');
  });

  it('detects experimental model names', () => {
    expect(isExperimentalModelName('gpt-4.1-preview')).toBe(true);
    expect(isExperimentalModelName('gpt-4o')).toBe(false);
  });

  it('groups provider models into display buckets', () => {
    const sections = groupModelsWithinProvider([
      { id: '1', name: 'gpt-4o', openRouterId: 'openai/gpt-4o', contextWindow: 128_000 },
      { id: '2', name: 'llama3.2' },
      { id: '3', name: 'gpt-4.1-preview' },
    ]);

    expect(sections.map((section) => section.bucket)).toEqual(['ready', 'pendingMetadata', 'experimental']);
    expect(countPendingMetadata(sections.flatMap((section) => section.models))).toBe(1);
  });

  it('humanizes OAuth subscription providers and labels missing providers', () => {
    expect(providerDisplayName('github-copilot-account')).toBe('GitHub Copilot (subscription)');
    expect(providerDisplayName('openai-account')).toBe('OpenAI (ChatGPT subscription)');
    expect(providerDisplayName('openai')).toBe('openai');
    expect(providerDisplayName('anthropic')).toBe('anthropic');
    expect(providerDisplayName(null)).toBe('No provider');
    expect(providerDisplayName(undefined)).toBe('No provider');
  });

  it('identifies subscription-billed models only', () => {
    expect(isSubscriptionModel({ id: '1', name: 'm', provider: { id: 'p', name: 'github-copilot-account', billingMode: 'subscription' } })).toBe(true);
    expect(isSubscriptionModel({ id: '2', name: 'm', provider: { id: 'p', name: 'openai', billingMode: 'metered' } })).toBe(false);
    expect(isSubscriptionModel({ id: '3', name: 'm', provider: null })).toBe(false);
    expect(isSubscriptionModel({ id: '4', name: 'm' })).toBe(false);
  });

  it('derives Hugging Face pipeline task chips, compact summaries, and searchable text', () => {
    const vlm = {
      id: '1',
      name: 'gpt-4o',
      interactionKind: 'generative' as const,
      inputModalities: ['text', 'image'],
      outputModalities: ['text'],
    };
    expect(modelPipelineTaskChips(vlm).map((c) => c.task)).toEqual(['image-text-to-text']);
    expect(formatModelPipelineSummary(vlm)).toBe('[image-text-to-text]');
    expect(modelSearchableCapabilitiesText(vlm)).toContain('image-to-text');
    expect(modelSearchableCapabilitiesText(vlm)).toContain('image text to text');

    const textOnly = { id: '2', name: 'llama3', interactionKind: 'generative' as const, inputModalities: ['text'], outputModalities: ['text'] };
    expect(formatModelPipelineSummary(textOnly)).toBe('');
  });
});
