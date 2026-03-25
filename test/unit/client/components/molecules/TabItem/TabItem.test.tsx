import { describe, expect, it } from 'bun:test';
import { TabItem } from '@/client/components/molecules/TabItem/TabItem';

describe('TabItem', () => {
  it('exports TabItem component', () => {
    expect(TabItem).toBeDefined();
    expect(typeof TabItem).toBe('function');
  });
});
