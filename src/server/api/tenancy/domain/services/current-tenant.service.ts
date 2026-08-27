import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { CurrentApiUserContract } from '../../../users/domain/contracts/current-api-user.contract';
import type { MarketplaceContextData } from '../../../users/inbound/middlewares/marketplace-trpc.context';
import { type CurrentTenant, CurrentTenantContract } from '../contracts/current-tenant.contract';
import type { TenantPermission } from '../policies/tenant-rbac.policy';
import { TenantRbacPolicy } from '../policies/tenant-rbac.policy';
import { TenantRepository } from '../repositories/tenant.repository';

@Injectable()
export class CurrentTenantService extends CurrentTenantContract {
  constructor(
    private currentUser: CurrentApiUserContract,
    private tenants: TenantRepository,
  ) {
    super();
  }
  async require(ctx: MarketplaceContextData, permission: TenantPermission = 'tenant:read'): Promise<CurrentTenant> {
    const userId = await this.currentUser.requireUserId(ctx);
    const personalTenant = await this.tenants.ensurePersonal(userId, ctx.displayName);
    // Existing desktop clients do not yet persist an active tenant selection.
    // Defaulting to the user's personal tenant keeps project sharing functional,
    // while an explicit header still selects organization tenants.
    const tenantId = ctx.tenantId ?? personalTenant.id;
    const tenant = await this.tenants.findTenant(tenantId);
    if (!tenant) throw new NotFoundException('Tenant not found');
    if (tenant.status !== 'active') throw new ForbiddenException('Tenant is not active');
    const membership = await this.tenants.findMembership(tenantId, userId);
    if (!membership || !TenantRbacPolicy.allows(membership.role, permission)) throw new ForbiddenException('Tenant permission denied');
    return { tenantId, userId, role: membership.role };
  }
}
