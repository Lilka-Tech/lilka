import type { TenantEntity } from '../entities/tenant.entity';
import type { TenantMemberEntity, TenantRole } from '../entities/tenant-member.entity';

export abstract class TenantRepository {
  abstract ensurePersonal(userId: string, displayName: string): Promise<TenantEntity>;
  abstract createOrganization(userId: string, name: string): Promise<TenantEntity>;
  abstract listForUser(userId: string): Promise<Array<{ tenant: TenantEntity; role: TenantRole }>>;
  abstract findMembership(tenantId: string, userId: string): Promise<TenantMemberEntity | null>;
  abstract findTenant(tenantId: string): Promise<TenantEntity | null>;
}
