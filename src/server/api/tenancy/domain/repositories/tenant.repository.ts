import type { TenantEntity } from '../entities/tenant.entity';
import type { TenantMemberEntity, TenantRole } from '../entities/tenant-member.entity';

export abstract class TenantRepository {
  abstract ensurePersonal(userId: string, displayName: string): Promise<TenantEntity>;
  abstract listForUser(userId: string): Promise<Array<{ tenant: TenantEntity; role: TenantRole }>>;
  abstract findMembership(tenantId: string, userId: string): Promise<TenantMemberEntity | null>;
  abstract findTenant(tenantId: string): Promise<TenantEntity | null>;
  abstract countOwners(tenantId: string): Promise<number>;
  abstract setRole(tenantId: string, actorUserId: string, userId: string, role: TenantRole): Promise<void>;
  abstract removeMember(tenantId: string, actorUserId: string, userId: string): Promise<void>;
  abstract transferOwnership(tenantId: string, actorUserId: string, nextOwnerId: string): Promise<void>;
  abstract createInvite(input: { tenantId: string; actorUserId: string; email: string; role: TenantRole; tokenHash: string; expiresAt: Date }): Promise<void>;
  abstract acceptInvite(input: { tokenHash: string; userId: string; email: string; now: Date }): Promise<TenantEntity>;
}
