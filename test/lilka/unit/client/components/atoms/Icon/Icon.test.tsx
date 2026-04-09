import { describe, expect, it } from 'bun:test';
import { Icon } from '@/client/lilka/components/atoms/Icon/Icon';

describe('Icon', () => {
  it('exports Icon component', () => {
    expect(Icon).toBeDefined();
    expect(typeof Icon).toBe('function');
  });
});
