import { describe, expect, it } from 'bun:test';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

describe('ProviderName enum - Apple Intelligence', () => {
  it('includes APPLE_INTELLIGENCE value', () => {
    expect(ProviderName.APPLE_INTELLIGENCE).toBe('apple-intelligence');
  });

  it('APPLE_INTELLIGENCE is a valid enum member', () => {
    const allValues = Object.values(ProviderName);
    expect(allValues).toContain('apple-intelligence');
  });
});
