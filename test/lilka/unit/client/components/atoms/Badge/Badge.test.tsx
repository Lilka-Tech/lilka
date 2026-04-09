import { describe, expect, it } from 'bun:test';
import { Badge } from '@/client/lilka/components/atoms/Badge/Badge';

describe('Badge', () => {
  it('exports Badge component', () => {
    expect(Badge).toBeDefined();
    expect(typeof Badge).toBe('function');
  });
});
