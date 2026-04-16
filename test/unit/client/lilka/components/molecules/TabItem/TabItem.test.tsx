import { describe, expect, it } from 'bun:test';
import { TabItem } from '@/client/lilka/components/molecules/TabItem';

describe('TabItem', () => {
  it('exports TabItem component', () => {
    expect(TabItem).toBeDefined();
    expect(typeof TabItem).toBe('function');
  });
});
