import type { MarketplaceContextData } from '../../../users/inbound/middlewares/marketplace-trpc.context';
import type { TenantRole } from '../entities/tenant-member.entity';
import type { TenantPermission } from '../policies/tenant-rbac.policy';

export interface CurrentTenant { tenantId: string; userId: string; role: TenantRole }
export abstract class CurrentTenantContract {
  abstract require(ctx: MarketplaceContextData, permission?: TenantPermission): Promise<CurrentTenant>;
}
