import { describe, expect, it } from 'bun:test';
import { isJevFamily, JEV_OUTPUT_MODALITIES } from '@/server/lilka/models/domain/services/jev-family';

describe('isJevFamily', () => {
  it('matches Jev-family identifiers case-insensitively by substring', () => {
    for (const identifier of ['jev-latest', 'typesafe/jev', 'jev-1.13.0', 'Jev', 'MY-JEV-MODEL', 'openrouter/typesafe/jev-preview']) {
      expect(isJevFamily(identifier)).toBe(true);
    }
  });

  it('does not match common generative model identifiers', () => {
    for (const identifier of ['gpt-4o', 'claude-3.5-sonnet', 'mistral-large-latest', 'gemini-1.5-pro', '']) {
      expect(isJevFamily(identifier)).toBe(false);
    }
  });

  it('matches when ANY of several identifiers is Jev (name, openRouterId, matched id)', () => {
    expect(isJevFamily('gpt-4o', null, 'typesafe/jev')).toBe(true);
    expect(isJevFamily(undefined, 'jev-latest', undefined)).toBe(true);
    expect(isJevFamily('gpt-4o', null, 'openai/gpt-4o')).toBe(false);
  });

  it('exposes the decision output modalities for the Jev family', () => {
    expect(JEV_OUTPUT_MODALITIES).toEqual(['decision:choice', 'decision:noul', 'decision:score']);
  });
});
