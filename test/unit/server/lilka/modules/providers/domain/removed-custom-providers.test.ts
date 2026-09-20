import { describe, expect, it } from 'bun:test';
import { isRemovedCustomProvider, removedCustomProviderKey } from '@/server/lilka/providers/domain/services/removed-custom-providers';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

describe('removed custom providers', () => {
  it('matches legacy landing demo names', () => {
    expect(isRemovedCustomProvider('Landing Demo Local')).toBe(true);
    expect(isRemovedCustomProvider('landing-demo-local')).toBe(true);
    expect(isRemovedCustomProvider('landing_demo_local')).toBe(true);
    expect(removedCustomProviderKey('Landing Demo Local')).toBe('landingdemolocal');
  });

  it('does not remove built-in providers', () => {
    expect(isRemovedCustomProvider(ProviderName.OPENAI)).toBe(false);
    expect(isRemovedCustomProvider('my-custom-host')).toBe(false);
  });
});
