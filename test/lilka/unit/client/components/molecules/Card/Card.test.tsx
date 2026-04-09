import { describe, expect, it } from 'bun:test';
import { Card } from '@/client/lilka/components/molecules/Card/Card';

describe('Card', () => {
  it('exports Card component', () => {
    expect(Card).toBeDefined();
    expect(typeof Card).toBe('function');
  });
});
