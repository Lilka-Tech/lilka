import { describe, expect, it } from 'bun:test';
import { ProviderClassifierService } from '@/server/lilka/providers/domain/services/provider-classifier.service';

const { isLocalProvider, isUnauthenticatedProvider, needsApiKey } = ProviderClassifierService;

describe('ProviderClassifier', () => {
  describe('isLocalProvider', () => {
    it('returns true for ollama', () => expect(isLocalProvider('ollama')).toBe(true));
    it('returns true for lmstudio', () => expect(isLocalProvider('lmstudio')).toBe(true));
    it('returns true for llamacpp', () => expect(isLocalProvider('llamacpp')).toBe(true));
    it('returns true for vllm', () => expect(isLocalProvider('vllm')).toBe(true));
    it('returns false for openai', () => expect(isLocalProvider('openai')).toBe(false));
    it('returns false for anthropic', () => expect(isLocalProvider('anthropic')).toBe(false));
    it('returns false for unknown string', () => expect(isLocalProvider('unknown')).toBe(false));
    it('returns false for empty string', () => expect(isLocalProvider('')).toBe(false));
  });

  describe('isUnauthenticatedProvider', () => {
    it('returns true for opencode', () => expect(isUnauthenticatedProvider('opencode')).toBe(true));
    it('returns true for openrouter', () =>
      expect(isUnauthenticatedProvider('openrouter')).toBe(true));
    it('returns true for lmstudio', () => expect(isUnauthenticatedProvider('lmstudio')).toBe(true));
    it('returns true for ollama', () => expect(isUnauthenticatedProvider('ollama')).toBe(true));
    it('returns true for llamacpp', () => expect(isUnauthenticatedProvider('llamacpp')).toBe(true));
    it('returns true for vllm', () => expect(isUnauthenticatedProvider('vllm')).toBe(true));
    it('returns false for anthropic', () =>
      expect(isUnauthenticatedProvider('anthropic')).toBe(false));
    it('returns false for openai', () => expect(isUnauthenticatedProvider('openai')).toBe(false));
  });

  describe('needsApiKey', () => {
    it('returns true for openai', () => expect(needsApiKey('openai')).toBe(true));
    it('returns true for anthropic', () => expect(needsApiKey('anthropic')).toBe(true));
    it('returns true for google', () => expect(needsApiKey('google')).toBe(true));
    it('returns true for groq', () => expect(needsApiKey('groq')).toBe(true));
    it('returns true for mistral', () => expect(needsApiKey('mistral')).toBe(true));
    it('returns true for grok', () => expect(needsApiKey('grok')).toBe(true));
    it('returns true for deepseek', () => expect(needsApiKey('deepseek')).toBe(true));
    it('returns true for perplexity', () => expect(needsApiKey('perplexity')).toBe(true));
    it('returns true for fireworks', () => expect(needsApiKey('fireworks')).toBe(true));
    it('returns true for cerebras', () => expect(needsApiKey('cerebras')).toBe(true));
    it('returns true for sambanova', () => expect(needsApiKey('sambanova')).toBe(true));
    it('returns false for ollama (local)', () => expect(needsApiKey('ollama')).toBe(false));
    it('returns false for llamacpp (local)', () => expect(needsApiKey('llamacpp')).toBe(false));
    it('returns false for vllm (local)', () => expect(needsApiKey('vllm')).toBe(false));
    it('returns false for lmstudio (local + unauth)', () =>
      expect(needsApiKey('lmstudio')).toBe(false));
    it('returns false for opencode (unauth)', () => expect(needsApiKey('opencode')).toBe(false));
    it('returns false for openrouter (unauth)', () =>
      expect(needsApiKey('openrouter')).toBe(false));
    // unknown providers are neither local nor unauthenticated, so they need API keys
    it('returns true for unknown provider', () => expect(needsApiKey('unknown')).toBe(true));
  });
});
