import { describe, expect, it } from 'bun:test';
import { Button } from '@/client/lilka/components/ui/button';

describe('Button', () => {
  it('exports Button component', () => {
    expect(Button).toBeDefined();
  });

  it('has displayName set', () => {
    expect(Button.displayName).toBe('Button');
  });
});
