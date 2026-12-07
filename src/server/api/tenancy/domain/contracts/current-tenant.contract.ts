import type { ApiRequestContext } from '../../../shared/contracts/api-request-context.contract';
import type { TenantRole } from '../entities/tenant-member.entity';

export type TenantPermission = string;

export interface CurrentTenant {
  tenantId: string;
  userId: string;
  role: TenantRole;
}

/**
 * Access is membership-only. Product-level roles and permissions belong to each app.
 * The optional permission argument is kept for call-site compatibility and is intentionally ignored.
 */
export abstract class CurrentTenantContract {
  abstract require(ctx: ApiRequestContext, permission?: TenantPermission): Promise<CurrentTenant>;
}
