import { describe, expect, it } from 'bun:test';
import { EntityListItem } from '@/client/lilka/components/molecules/EntityListItem';

describe('EntityListItem', () => {
  it('exports the EntityListItem component', () => {
    expect(EntityListItem).toBeDefined();
    expect(typeof EntityListItem).toBe('function');
  });
});
