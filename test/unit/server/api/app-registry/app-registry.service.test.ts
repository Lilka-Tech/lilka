import { describe, expect, it } from 'bun:test';
import { AppRegistryService } from '@/server/api/app-registry/domain/services/app-registry.service';

function registry(capabilities: string[]) {
  return new AppRegistryService({ effective: async () => ({ capabilities, limits: {} }) } as any);
}

describe('AppRegistryService', () => {
  it('disables coding-agents for personal/free tenants', async () => {
    const [app] = await registry([]).listForTenant('tenant-personal');
    expect(app.key).toBe('coding-agents');
    expect(app.enabled).toBe(false);
  });

  it('enables coding-agents when the organization plan grants the app capability', async () => {
    const [app] = await registry(['cloud_runs', 'app:coding-agents']).listForTenant('tenant-team');
    expect(app.enabled).toBe(true);
  });

  it('fails closed when only one required capability is present', async () => {
    const [app] = await registry(['cloud_runs']).listForTenant('tenant-partial');
    expect(app.enabled).toBe(false);
  });
});
