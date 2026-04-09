import { describe, expect, it } from 'bun:test';
import { executeStream } from '@/client/lilka/utils/stream';

describe('stream utility', () => {
  it('exports executeStream function', () => {
    expect(typeof executeStream).toBe('function');
  });
});
