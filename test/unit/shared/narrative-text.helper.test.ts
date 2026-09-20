import { describe, expect, it } from 'bun:test';
import { appendNarrativeText } from '@/shared/helpers/narrative-text.helper';

describe('appendNarrativeText', () => {
  it('concatenates unrelated streaming deltas without dropping boundary spaces', () => {
    expect(appendNarrativeText('visualização', ' são `summary`')).toBe('visualização são `summary`');
    expect(appendNarrativeText('modo `summary` exibe', ' apenas texto.')).toBe('modo `summary` exibe apenas texto.');
  });

  it('accepts ACP upserts that extend the current snapshot', () => {
    expect(appendNarrativeText('Os dois modos', 'Os dois modos de visualização')).toBe('Os dois modos de visualização');
  });

  it('replaces the snapshot when the provider sends a longer unrelated upsert', () => {
    expect(appendNarrativeText('abc', 'xyz')).toBe('xyz');
  });
});
