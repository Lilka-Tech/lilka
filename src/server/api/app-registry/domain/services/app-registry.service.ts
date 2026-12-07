import { Injectable } from '@nestjs/common';
import { EntitlementPolicy } from '@/server/api/billing/domain/services/entitlement.policy';

export type PlatformApp = {
  key: string;
  name: string;
  description: string;
  url: string;
  requiredCapabilities: string[];
};

@Injectable()
export class AppRegistryService {
  constructor(private readonly entitlements: EntitlementPolicy) {}

  list(): PlatformApp[] {
    return [
      {
        key: 'coding-agents',
        name: 'Coding Agents',
        description: 'Run Lilka coding agents in the cloud against a project repository.',
        url: (process.env.CODING_AGENTS_PUBLIC_URL ?? 'http://127.0.0.1:3003').replace(/\/$/, ''),
        requiredCapabilities: ['cloud_runs', 'app:coding-agents'],
      },
    ];
  }

  async listForTenant(tenantId: string): Promise<Array<PlatformApp & { enabled: boolean }>> {
    const entitlement = await this.entitlements.effective(tenantId);
    return this.list().map((app) => ({
      ...app,
      enabled: app.requiredCapabilities.every((capability) => (entitlement.capabilities as string[]).includes(capability)),
    }));
  }
}
