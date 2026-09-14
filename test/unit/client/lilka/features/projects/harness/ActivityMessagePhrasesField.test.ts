import { describe, expect, it } from 'bun:test';
import { parseActivityPhraseLines } from '@/client/lilka/features/projects/harness/sections/ActivityMessagePhrasesField';

describe('parseActivityPhraseLines', () => {
  it('returns one empty row for blank values', () => {
    expect(parseActivityPhraseLines()).toEqual(['']);
    expect(parseActivityPhraseLines('')).toEqual(['']);
  });

  it('splits stored newline-separated phrases', () => {
    expect(parseActivityPhraseLines('Preparing context\nConnecting to the model')).toEqual(['Preparing context', 'Connecting to the model']);
  });
});
