import { describe, expect, it } from 'bun:test';
import { StringHelper } from '@/server/shared/helpers/string.helper';

describe('uniqueNonEmpty', () => {
  it('removes duplicates', () => {
    expect(StringHelper.uniqueNonEmpty(['a', 'b', 'a'])).toEqual(['a', 'b']);
  });

  it('filters out empty strings', () => {
    expect(StringHelper.uniqueNonEmpty(['a', '', 'b'])).toEqual(['a', 'b']);
  });

  it('filters out null and undefined', () => {
    expect(StringHelper.uniqueNonEmpty(['a', null, undefined, 'b'])).toEqual(['a', 'b']);
  });

  it('filters out whitespace-only strings', () => {
    expect(StringHelper.uniqueNonEmpty(['a', '  ', '\t', 'b'])).toEqual(['a', 'b']);
  });

  it('returns empty array for all-empty input', () => {
    expect(StringHelper.uniqueNonEmpty(['', null, undefined])).toEqual([]);
  });

  it('returns empty array for empty input', () => {
    expect(StringHelper.uniqueNonEmpty([])).toEqual([]);
  });

  it('preserves order of first occurrence', () => {
    expect(StringHelper.uniqueNonEmpty(['c', 'a', 'b', 'a', 'c'])).toEqual(['c', 'a', 'b']);
  });

  it('handles single element', () => {
    expect(StringHelper.uniqueNonEmpty(['hello'])).toEqual(['hello']);
  });

  it('handles all duplicates', () => {
    expect(StringHelper.uniqueNonEmpty(['x', 'x', 'x'])).toEqual(['x']);
  });

  it('handles mixed nullish and whitespace values', () => {
    expect(StringHelper.uniqueNonEmpty([null, '', '  ', undefined, '\n', 'valid'])).toEqual(['valid']);
  });
});
