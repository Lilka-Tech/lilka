import { describe, expect, it } from 'bun:test';
import { ProviderClassifier } from '@/server/lilka/providers/domain/services/provider-classifier.service';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';

describe('ProviderClassifier', () => {
  describe('isLocal', () => {
    it('returns true for ollama', () => expect(ProviderClassifier.isLocal('ollama')).toBe(true));
    it('returns true for lmstudio', () => expect(ProviderClassifier.isLocal('lmstudio')).toBe(true));
    it('returns true for llamacpp', () => expect(ProviderClassifier.isLocal('llamacpp')).toBe(true));
    it('returns true for vllm', () => expect(ProviderClassifier.isLocal('vllm')).toBe(true));
    it('returns true for Apple Intelligence', () => expect(ProviderClassifier.isLocal('apple-intelligence')).toBe(true));
    it('returns true for the custom local Laya provider', () => expect(ProviderClassifier.isLocal('laya-local')).toBe(true));
    it('returns false for openai', () => expect(ProviderClassifier.isLocal('openai')).toBe(false));
    it('returns false for anthropic', () => expect(ProviderClassifier.isLocal('anthropic')).toBe(false));
    it('returns false for unknown string', () => expect(ProviderClassifier.isLocal('unknown')).toBe(false));
    it('returns false for empty string', () => expect(ProviderClassifier.isLocal('')).toBe(false));
  });

  describe('defaultBillingMode', () => {
    it('classifies local, hosted, and custom providers', () => {
      expect(ProviderClassifier.defaultBillingMode('lmstudio')).toBe(ProviderBillingMode.LOCAL);
      expect(ProviderClassifier.defaultBillingMode('laya-local')).toBe(ProviderBillingMode.LOCAL);
      expect(ProviderClassifier.defaultBillingMode('openai')).toBe(ProviderBillingMode.METERED);
      expect(ProviderClassifier.defaultBillingMode('deepinfra')).toBe(ProviderBillingMode.METERED);
      expect(ProviderClassifier.defaultBillingMode('bedrock')).toBe(ProviderBillingMode.METERED);
      expect(ProviderClassifier.defaultBillingMode('azure')).toBe(ProviderBillingMode.METERED);
      expect(ProviderClassifier.defaultBillingMode('custom')).toBe(ProviderBillingMode.UNKNOWN);
    });
  });

  describe('isUnauthenticated', () => {
    it('returns true for opencode', () => expect(ProviderClassifier.isUnauthenticated('opencode')).toBe(true));
    it('returns true for openrouter', () => expect(ProviderClassifier.isUnauthenticated('openrouter')).toBe(true));
    it('returns true for lmstudio', () => expect(ProviderClassifier.isUnauthenticated('lmstudio')).toBe(true));
    it('returns true for ollama', () => expect(ProviderClassifier.isUnauthenticated('ollama')).toBe(true));
    it('returns true for llamacpp', () => expect(ProviderClassifier.isUnauthenticated('llamacpp')).toBe(true));
    it('returns true for vllm', () => expect(ProviderClassifier.isUnauthenticated('vllm')).toBe(true));
    it('returns false for anthropic', () => expect(ProviderClassifier.isUnauthenticated('anthropic')).toBe(false));
    it('returns false for openai', () => expect(ProviderClassifier.isUnauthenticated('openai')).toBe(false));
  });

  describe('needsApiKey', () => {
    it('returns true for openai', () => expect(ProviderClassifier.needsApiKey('openai')).toBe(true));
    it('returns true for anthropic', () => expect(ProviderClassifier.needsApiKey('anthropic')).toBe(true));
    it('returns true for google', () => expect(ProviderClassifier.needsApiKey('google')).toBe(true));
    it('returns true for groq', () => expect(ProviderClassifier.needsApiKey('groq')).toBe(true));
    it('returns true for mistral', () => expect(ProviderClassifier.needsApiKey('mistral')).toBe(true));
    it('returns true for grok', () => expect(ProviderClassifier.needsApiKey('grok')).toBe(true));
    it('returns true for deepseek', () => expect(ProviderClassifier.needsApiKey('deepseek')).toBe(true));
    it('returns true for perplexity', () => expect(ProviderClassifier.needsApiKey('perplexity')).toBe(true));
    it('returns true for fireworks', () => expect(ProviderClassifier.needsApiKey('fireworks')).toBe(true));
    it('returns true for cerebras', () => expect(ProviderClassifier.needsApiKey('cerebras')).toBe(true));
    it('returns true for sambanova', () => expect(ProviderClassifier.needsApiKey('sambanova')).toBe(true));
    it('returns true for azure', () => expect(ProviderClassifier.needsApiKey('azure')).toBe(true));
    it('returns true for nebius', () => expect(ProviderClassifier.needsApiKey('nebius')).toBe(true));
    it('returns true for crusoe', () => expect(ProviderClassifier.needsApiKey('crusoe')).toBe(true));
    it('returns true for baseten', () => expect(ProviderClassifier.needsApiKey('baseten')).toBe(true));
    it('returns true for deepinfra', () => expect(ProviderClassifier.needsApiKey('deepinfra')).toBe(true));
    it('returns true for google-vertex', () => expect(ProviderClassifier.needsApiKey('google-vertex')).toBe(true));
    it('returns true for parasail', () => expect(ProviderClassifier.needsApiKey('parasail')).toBe(true));
    it('returns true for scaleway', () => expect(ProviderClassifier.needsApiKey('scaleway')).toBe(true));
    it('returns true for novita', () => expect(ProviderClassifier.needsApiKey('novita')).toBe(true));
    it('returns true for bedrock', () => expect(ProviderClassifier.needsApiKey('bedrock')).toBe(true));
    it('returns true for coreweave', () => expect(ProviderClassifier.needsApiKey('coreweave')).toBe(true));
    it('returns false for ollama (local)', () => expect(ProviderClassifier.needsApiKey('ollama')).toBe(false));
    it('returns false for llamacpp (local)', () => expect(ProviderClassifier.needsApiKey('llamacpp')).toBe(false));
    it('returns false for vllm (local)', () => expect(ProviderClassifier.needsApiKey('vllm')).toBe(false));
    it('returns false for lmstudio (local + unauth)', () => expect(ProviderClassifier.needsApiKey('lmstudio')).toBe(false));
    it('returns false for opencode (unauth)', () => expect(ProviderClassifier.needsApiKey('opencode')).toBe(false));
    it('returns false for openrouter (unauth)', () => expect(ProviderClassifier.needsApiKey('openrouter')).toBe(false));
    // unknown providers are neither local nor unauthenticated, so they need API keys
    it('returns true for unknown provider', () => expect(ProviderClassifier.needsApiKey('unknown')).toBe(true));
  });
});
