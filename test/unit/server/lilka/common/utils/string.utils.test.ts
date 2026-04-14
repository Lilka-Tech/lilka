import { describe, expect, it } from 'bun:test';
import { StringHelper } from '@/server/shared/domain/helpers/string.helper';

describe('StringHelper.uniqueNonEmpty', () => {
  const helper = new StringHelper();

  it('removes duplicates', () => {
    expect(helper.uniqueNonEmpty(['a', 'b', 'a'])).toEqual(['a', 'b']);
  });

  it('filters out empty strings', () => {
    expect(helper.uniqueNonEmpty(['a', '', 'b'])).toEqual(['a', 'b']);
  });

  it('filters out null and undefined', () => {
    expect(helper.uniqueNonEmpty(['a', null, undefined, 'b'])).toEqual(['a', 'b']);
  });

  it('filters out whitespace-only strings', () => {
    expect(helper.uniqueNonEmpty(['a', '  ', '\t', 'b'])).toEqual(['a', 'b']);
  });

  it('returns empty array for all-empty input', () => {
    expect(helper.uniqueNonEmpty(['', null, undefined])).toEqual([]);
  });

  it('returns empty array for empty input', () => {
    expect(helper.uniqueNonEmpty([])).toEqual([]);
  });

  it('preserves order of first occurrence', () => {
    expect(helper.uniqueNonEmpty(['c', 'a', 'b', 'a', 'c'])).toEqual(['c', 'a', 'b']);
  });

  it('handles single element', () => {
    expect(helper.uniqueNonEmpty(['hello'])).toEqual(['hello']);
  });

  it('handles all duplicates', () => {
    expect(helper.uniqueNonEmpty(['x', 'x', 'x'])).toEqual(['x']);
  });

  it('handles mixed nullish and whitespace values', () => {
    expect(helper.uniqueNonEmpty([null, '', '  ', undefined, '\n', 'valid'])).toEqual(['valid']);
  });
});
