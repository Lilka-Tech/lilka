import { describe, expect, it } from 'bun:test';
import {
  ALL_PROVIDER_CONFIGS,
  APPLE_INTELLIGENCE_CONFIG,
} from '@/server/lilka/providers/outbound/seed/providers.config';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

describe('APPLE_INTELLIGENCE_CONFIG', () => {
  it('has correct name', () => {
    expect(APPLE_INTELLIGENCE_CONFIG.name).toBe(ProviderName.APPLE_INTELLIGENCE);
  });

  it('has localhost baseUrl with /v1 path', () => {
    expect(APPLE_INTELLIGENCE_CONFIG.baseUrl).toBe('http://localhost:8080/v1');
  });

  it('is NOT included in ALL_PROVIDER_CONFIGS (conditionally seeded)', () => {
    const configNames = ALL_PROVIDER_CONFIGS.map((c) => c.name);
    expect(configNames).not.toContain(ProviderName.APPLE_INTELLIGENCE);
  });
});
