import { describe, expect, it } from 'bun:test';
import { Input } from '@/client/components/atoms/Input/Input';

describe('Input', () => {
  it('exports Input component', () => {
    expect(Input).toBeDefined();
  });

  it('has displayName set', () => {
    expect(Input.displayName).toBe('Input');
  });
});
