import { describe, expect, it } from 'bun:test';
import { useAttachments } from '@/client/hooks/useAttachments';

describe('useAttachments', () => {
  it('exports useAttachments hook', () => {
    expect(useAttachments).toBeDefined();
    expect(typeof useAttachments).toBe('function');
  });
});
