import { describe, expect, it } from 'bun:test';
import {
  FREE_ACP_REGISTRY_IDS,
  FREE_OAUTH_ACCOUNT_PROVIDERS,
  FREE_TIER_API_PROVIDERS,
  isFreeAllowlistedProvider,
  isFreeModel,
  isFreeOAuthAccountProvider,
  isFreeTierApiProvider,
} from '@/server/lilka/providers/domain/services/free-provider-allowlist.config';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

describe('free-provider-allowlist', () => {
  it('classifies curated free API tiers', () => {
    expect(isFreeTierApiProvider(ProviderName.GROQ)).toBe(true);
    expect(isFreeTierApiProvider(ProviderName.OPENROUTER)).toBe(true);
    expect(isFreeTierApiProvider('GROQ')).toBe(true); // case-insensitive
    expect(isFreeTierApiProvider(ProviderName.OPENAI)).toBe(false);
    expect(isFreeTierApiProvider(undefined)).toBe(false);
  });

  it('classifies OAuth subscription accounts as free', () => {
    expect(isFreeOAuthAccountProvider('github-copilot-account')).toBe(true);
    expect(isFreeOAuthAccountProvider('openai-account')).toBe(true);
    expect(isFreeOAuthAccountProvider('slack')).toBe(false);
  });

  it('unifies free-resource detection', () => {
    expect(isFreeAllowlistedProvider(ProviderName.OPENROUTER)).toBe(true);
    expect(isFreeAllowlistedProvider('openai-account')).toBe(true);
    expect(isFreeAllowlistedProvider(ProviderName.OPENCODE)).toBe(false);
    expect(isFreeAllowlistedProvider(ProviderName.CEREBRAS)).toBe(false);
    expect(isFreeAllowlistedProvider(ProviderName.ANTHROPIC)).toBe(false);
  });

  describe('isFreeModel', () => {
    it('is free when the provider is an exclusive free tier regardless of price', () => {
      expect(isFreeModel({ provider: { name: ProviderName.GROQ } })).toBe(true);
      expect(isFreeModel({ provider: { name: ProviderName.GROQ }, pricePerMTokensIn: 5, pricePerMTokensOut: 5 })).toBe(true);
    });

    it('requires a free signal for mixed-catalog allowlisted providers', () => {
      expect(isFreeModel({ provider: { name: ProviderName.MISTRAL }, pricePerMTokensIn: 3, pricePerMTokensOut: 6 })).toBe(false);
      expect(isFreeModel({ provider: { name: ProviderName.MISTRAL }, pricePerMTokensIn: 0, pricePerMTokensOut: 0 })).toBe(true);
      expect(isFreeModel({ provider: { name: ProviderName.GOOGLE }, name: 'gemini-2.0-flash' })).toBe(false);
      expect(isFreeModel({ provider: { name: ProviderName.GOOGLE }, name: 'gemini-2.0-flash', pricePerMTokensIn: 0, pricePerMTokensOut: 0 })).toBe(true);
    });

    it('is free when a reported price is zero', () => {
      expect(isFreeModel({ provider: { name: ProviderName.OPENAI }, pricePerMTokensIn: 0, pricePerMTokensOut: 0 })).toBe(true);
    });

    it('is not free when a reported price is positive', () => {
      expect(isFreeModel({ provider: { name: ProviderName.OPENAI }, pricePerMTokensIn: 3, pricePerMTokensOut: 6 })).toBe(false);
    });

    it('is not free when no price signal and provider is not allowlisted', () => {
      expect(isFreeModel({ provider: { name: ProviderName.OPENAI } })).toBe(false);
      expect(isFreeModel({ provider: { name: ProviderName.OPENAI }, pricePerMTokensIn: null, pricePerMTokensOut: null })).toBe(false);
    });

    it('never treats the umbrella provider itself as a pool member', () => {
      expect(isFreeModel({ provider: { name: ProviderName.LILKA_FREE }, pricePerMTokensIn: 0, pricePerMTokensOut: 0 })).toBe(false);
    });

    it('is not free without a provider', () => {
      expect(isFreeModel({ provider: null })).toBe(false);
      expect(isFreeModel({})).toBe(false);
    });
  });

  it('includes only free OpenRouter variants even with a paid-capable API key', () => {
    expect(isFreeModel({ name: 'vendor/model:free', provider: { name: ProviderName.OPENROUTER } })).toBe(true);
    expect(isFreeModel({ name: 'openrouter/free', provider: { name: ProviderName.OPENROUTER } })).toBe(true);
    expect(isFreeModel({ name: 'vendor/paid', provider: { name: ProviderName.OPENROUTER }, pricePerMTokensIn: 3 })).toBe(false);
    expect(isFreeModel({ name: 'vendor/unknown', provider: { name: ProviderName.OPENROUTER } })).toBe(false);
    expect(
      isFreeModel({
        name: 'meta-llama/llama-3.3-70b-instruct',
        openRouterId: 'meta-llama/llama-3.3-70b-instruct',
        provider: { name: ProviderName.OPENROUTER },
        pricePerMTokensIn: 0,
        pricePerMTokensOut: 0,
      }),
    ).toBe(true);
  });

  it('exposes non-empty curated catalogs', () => {
    expect(FREE_TIER_API_PROVIDERS.length).toBeGreaterThan(0);
    expect(FREE_OAUTH_ACCOUNT_PROVIDERS.length).toBeGreaterThan(0);
    expect(FREE_ACP_REGISTRY_IDS).toEqual(['kilo', 'grok-build', 'antigravity-acp', 'mistral-vibe', 'opencode']);
    expect(FREE_TIER_API_PROVIDERS).not.toContain(ProviderName.OPENCODE);
    expect(FREE_TIER_API_PROVIDERS).not.toContain(ProviderName.CEREBRAS);
  });
});
