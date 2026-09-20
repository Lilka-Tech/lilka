import { describe, expect, it } from 'bun:test';
import { isSubscriptionModel, providerDisplayName } from '@/client/lilka/features/console/modelPresentation';

describe('providerDisplayName', () => {
  it('humanizes OAuth subscription providers (Copilot and OpenAI)', () => {
    expect(providerDisplayName('github-copilot-account')).toBe('GitHub Copilot (subscription)');
    expect(providerDisplayName('openai-account')).toBe('OpenAI (ChatGPT subscription)');
  });

  it('passes through regular provider names and labels missing providers', () => {
    expect(providerDisplayName('openai')).toBe('openai');
    expect(providerDisplayName('anthropic')).toBe('anthropic');
    expect(providerDisplayName(null)).toBe('No provider');
    expect(providerDisplayName(undefined)).toBe('No provider');
  });
});

describe('isSubscriptionModel', () => {
  it('is true only for models from a subscription-billed provider', () => {
    expect(isSubscriptionModel({ id: '1', name: 'm', provider: { id: 'p', name: 'github-copilot-account', billingMode: 'subscription' } })).toBe(true);
    expect(isSubscriptionModel({ id: '2', name: 'm', provider: { id: 'p', name: 'openai', billingMode: 'metered' } })).toBe(false);
    expect(isSubscriptionModel({ id: '3', name: 'm', provider: null })).toBe(false);
    expect(isSubscriptionModel({ id: '4', name: 'm' })).toBe(false);
  });
});
