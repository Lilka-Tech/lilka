import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { type ApiRequestContext, CurrentApiUserContract } from '../../../shared/contracts/api-request-context.contract';
import { type CurrentTenant, CurrentTenantContract } from '../contracts/current-tenant.contract';
import { TenantRepository } from '../repositories/tenant.repository';

@Injectable()
export class CurrentTenantService extends CurrentTenantContract {
  constructor(
    private currentUser: CurrentApiUserContract,
    private tenants: TenantRepository,
  ) {
    super();
  }

  async require(ctx: ApiRequestContext): Promise<CurrentTenant> {
    const userId = await this.currentUser.requireUserId(ctx);
    const personalTenant = await this.tenants.ensurePersonal(userId, ctx.displayName);
    const tenantId = ctx.tenantId ?? personalTenant.id;
    const tenant = await this.tenants.findTenant(tenantId);
    if (!tenant) throw new NotFoundException('Tenant not found');
    if (tenant.status !== 'active') throw new ForbiddenException('Tenant is not active');
    const membership = await this.tenants.findMembership(tenantId, userId);
    if (!membership) throw new ForbiddenException('Tenant access denied');
    return { tenantId, userId, role: membership.role };
  }
}
