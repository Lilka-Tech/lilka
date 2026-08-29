import type { ApiRequestContext } from '../../../shared/contracts/api-request-context.contract';
import type { TenantRole } from '../entities/tenant-member.entity';
import type { TenantPermission } from '../policies/tenant-rbac.policy';

export interface CurrentTenant {
  tenantId: string;
  userId: string;
  role: TenantRole;
}
export abstract class CurrentTenantContract {
  abstract require(ctx: ApiRequestContext, permission?: TenantPermission): Promise<CurrentTenant>;
}
