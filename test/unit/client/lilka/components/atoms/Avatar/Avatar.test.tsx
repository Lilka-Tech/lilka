import { describe, expect, it } from 'bun:test';
import { Avatar } from '@/client/lilka/components/ui/avatar';

describe('Avatar', () => {
  it('exports Avatar component', () => {
    expect(Avatar).toBeDefined();
    expect(typeof Avatar).toBe('object');
  });

  it('has correct display name', () => {
    expect(Avatar.displayName).toBeDefined();
  });
});
