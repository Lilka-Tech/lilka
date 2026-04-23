import { describe, expect, it } from 'bun:test';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';

describe('EmptyState', () => {
  it('exports EmptyState component', () => {
    expect(EmptyState).toBeDefined();
    expect(typeof EmptyState).toBe('function');
  });
});
