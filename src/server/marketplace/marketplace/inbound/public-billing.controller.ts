import { Controller, Get, Headers } from '@nestjs/common';
import { EntitlementPolicy } from '@/server/api/billing/domain/services/entitlement.policy';
import { QuotaStatusService } from '@/server/api/billing/domain/services/quota-status.service';
import { RestTenantContextService } from '@/server/apps/coding-agents/cloud/inbound/rest-tenant-context.service';
@Controller('v1/billing')
export class PublicBillingController {
  constructor(
    private readonly entitlements: EntitlementPolicy,
    private readonly quotas: QuotaStatusService,
    private readonly context: RestTenantContextService,
  ) {}
  @Get('summary') async summary(@Headers('authorization') auth: string | undefined, @Headers('x-lilka-tenant-id') tenantId: string | undefined) {
    const tenant = await this.context.require(auth, tenantId, 'tenant:read');
    const [entitlement, quota] = await Promise.all([this.entitlements.effective(tenant.tenantId), this.quotas.current(tenant.tenantId)]);
    return { entitlement, quota };
  }
}
