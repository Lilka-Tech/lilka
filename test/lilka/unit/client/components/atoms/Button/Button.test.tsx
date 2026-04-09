import { describe, expect, it } from 'bun:test';
import { Button } from '@/client/lilka/components/atoms/Button/Button';

describe('Button', () => {
  it('exports Button component', () => {
    expect(Button).toBeDefined();
  });

  it('has displayName set', () => {
    expect(Button.displayName).toBe('Button');
  });
});
