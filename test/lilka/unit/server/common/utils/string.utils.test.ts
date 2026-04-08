import { describe, expect, it } from 'bun:test';
import { uniqueNonEmpty } from '@/server/shared/common/utils/string.utils';

describe('uniqueNonEmpty', () => {
  it('removes duplicates', () => {
    expect(uniqueNonEmpty(['a', 'b', 'a'])).toEqual(['a', 'b']);
  });

  it('filters out empty strings', () => {
    expect(uniqueNonEmpty(['a', '', 'b'])).toEqual(['a', 'b']);
  });

  it('filters out null and undefined', () => {
    expect(uniqueNonEmpty(['a', null, undefined, 'b'])).toEqual(['a', 'b']);
  });

  it('filters out whitespace-only strings', () => {
    expect(uniqueNonEmpty(['a', '  ', '\t', 'b'])).toEqual(['a', 'b']);
  });

  it('returns empty array for all-empty input', () => {
    expect(uniqueNonEmpty(['', null, undefined])).toEqual([]);
  });

  it('returns empty array for empty input', () => {
    expect(uniqueNonEmpty([])).toEqual([]);
  });

  it('preserves order of first occurrence', () => {
    expect(uniqueNonEmpty(['c', 'a', 'b', 'a', 'c'])).toEqual(['c', 'a', 'b']);
  });

  it('handles single element', () => {
    expect(uniqueNonEmpty(['hello'])).toEqual(['hello']);
  });

  it('handles all duplicates', () => {
    expect(uniqueNonEmpty(['x', 'x', 'x'])).toEqual(['x']);
  });

  it('handles mixed nullish and whitespace values', () => {
    expect(uniqueNonEmpty([null, '', '  ', undefined, '\n', 'valid'])).toEqual(['valid']);
  });
});
