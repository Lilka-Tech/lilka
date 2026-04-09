import { describe, expect, it } from 'bun:test';
import { Avatar } from '@/client/lilka/components/atoms/Avatar/Avatar';

describe('Avatar', () => {
  it('exports Avatar component', () => {
    expect(Avatar).toBeDefined();
    expect(typeof Avatar).toBe('function');
  });

  it('has correct display name', () => {
    expect(Avatar.name).toBe('Avatar');
  });
});
