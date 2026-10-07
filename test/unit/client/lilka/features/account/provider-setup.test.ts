import { describe, expect, it } from 'bun:test';
import { hasAnyConfiguredProvider, isProviderReady, isProviderSetupRoute } from '@/client/lilka/features/account/provider-setup';

describe('provider onboarding helpers', () => {
  it('treats providers with keys or optional configuration as ready', () => {
    expect(isProviderReady({ hasApiKey: true, configurationRequired: true, authFields: null })).toBe(true);
    expect(isProviderReady({ hasApiKey: false, configurationRequired: false, authFields: null })).toBe(true);
    expect(
      isProviderReady({
        hasApiKey: false,
        configurationRequired: true,
        authFields: [{ target: 'header', name: 'Authorization', configured: true }],
      }),
    ).toBe(true);
    expect(
      isProviderReady({
        hasApiKey: false,
        configurationRequired: true,
        authFields: [{ target: 'header', name: 'Authorization', configured: false }],
      }),
    ).toBe(false);
  });

  it('detects when any provider is configured', () => {
    expect(
      hasAnyConfiguredProvider([
        { hasApiKey: false, configurationRequired: true, authFields: [{ target: 'header', name: 'Authorization', configured: false }] },
        { hasApiKey: true, configurationRequired: true, authFields: null },
      ]),
    ).toBe(true);
  });

  it('recognizes the console providers onboarding route', () => {
    expect(isProviderSetupRoute('/projects', '?view=console&section=providers')).toBe(true);
    expect(isProviderSetupRoute('/projects', '?view=console&section=models')).toBe(false);
  });
});
