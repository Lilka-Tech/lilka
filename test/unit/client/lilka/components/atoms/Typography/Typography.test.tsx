import { describe, expect, it } from 'bun:test';
import { Typography } from '@/client/lilka/components/atoms/typography';

describe('Typography', () => {
  it('exports Typography component', () => {
    expect(Typography).toBeDefined();
    expect(typeof Typography).toBe('function');
  });
});
