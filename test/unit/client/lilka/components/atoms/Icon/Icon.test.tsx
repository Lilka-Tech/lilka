import { describe, expect, it } from 'bun:test';
import { Icon } from '@/client/lilka/components/ui/icon';

describe('Icon', () => {
  it('exports Icon component', () => {
    expect(Icon).toBeDefined();
    expect(typeof Icon).toBe('function');
  });
});
