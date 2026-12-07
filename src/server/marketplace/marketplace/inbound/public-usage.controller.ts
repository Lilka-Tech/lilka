import { Controller, Get, Headers, Query } from '@nestjs/common';
import { UsageLedgerService } from '@/server/api/billing/domain/services/usage-ledger.service';
import { RestTenantContextService } from '@/server/apps/coding-agents/cloud/inbound/rest-tenant-context.service';
@Controller('v1/usage')
export class PublicUsageController {
  constructor(
    private readonly usage: UsageLedgerService,
    private readonly context: RestTenantContextService,
  ) {}
  @Get() async get(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:read', 'usage:read');
    const end = to ? new Date(to) : new Date();
    const start = from ? new Date(from) : new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 1));
    return this.usage.aggregate(tenant.tenantId, start, end);
  }
}
