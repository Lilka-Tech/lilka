import { describe, expect, it } from 'bun:test';
import { Input } from '@/client/lilka/components/ui/input';

describe('Input', () => {
  it('exports Input component', () => {
    expect(Input).toBeDefined();
  });

  it('has displayName set', () => {
    expect(Input.displayName).toBe('Input');
  });
});
