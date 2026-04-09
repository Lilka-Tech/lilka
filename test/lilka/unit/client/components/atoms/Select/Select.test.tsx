import { describe, expect, it } from 'bun:test';
import { Select } from '@/client/lilka/components/atoms/Select/Select';

describe('Select', () => {
  it('exports Select component', () => {
    expect(Select).toBeDefined();
    expect(typeof Select).toBe('function');
  });
});
