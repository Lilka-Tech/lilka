import { createHash, randomBytes } from 'node:crypto';
import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import { CurrentApiUserContract } from '../../../shared/contracts/api-request-context.contract';
import type { MarketplaceContextData } from '../../../users/inbound/middlewares/marketplace-trpc.context';
import { CurrentTenantContract } from '../../domain/contracts/current-tenant.contract';
import { TenantRepository } from '../../domain/repositories/tenant.repository';
import {
  AcceptTenantInviteSchema,
  type ChangeTenantMemberRole,
  ChangeTenantMemberRoleSchema,
  type InviteTenantMember,
  InviteTenantMemberOutputSchema,
  InviteTenantMemberSchema,
  type RemoveTenantMember,
  RemoveTenantMemberSchema,
  SuccessSchema,
  TenantOutputSchema,
  type TransferTenantOwnership,
  TransferTenantOwnershipSchema,
} from '../dtos/tenant.dto';

@Router({ alias: 'tenants' })
export class TenantRouter {
  constructor(
    private currentUser: CurrentApiUserContract,
    private currentTenant: CurrentTenantContract,
    private tenants: TenantRepository,
  ) {}
  @Query({ output: TenantOutputSchema.array() })
  async list(@Ctx() ctx: MarketplaceContextData) {
    const userId = await this.currentUser.requireUserId(ctx);
    await this.tenants.ensurePersonal(userId, ctx.displayName);
    return (await this.tenants.listForUser(userId)).map(({ tenant, role }) => ({
      id: tenant.id,
      slug: tenant.slug,
      name: tenant.name,
      type: tenant.type,
      status: tenant.status,
      role,
    }));
  }
  @Mutation({ input: ChangeTenantMemberRoleSchema, output: SuccessSchema })
  async setMemberRole(@Ctx() ctx: MarketplaceContextData, @Input() input: ChangeTenantMemberRole) {
    const active = await this.currentTenant.require(ctx, 'members:manage');
    await this.tenants.setRole(active.tenantId, active.userId, input.userId, input.role);
    return { success: true as const };
  }
  @Mutation({ input: RemoveTenantMemberSchema, output: SuccessSchema })
  async removeMember(@Ctx() ctx: MarketplaceContextData, @Input() input: RemoveTenantMember) {
    const active = await this.currentTenant.require(ctx, 'members:manage');
    await this.tenants.removeMember(active.tenantId, active.userId, input.userId);
    return { success: true as const };
  }
  @Mutation({ input: TransferTenantOwnershipSchema, output: SuccessSchema })
  async transferOwnership(@Ctx() ctx: MarketplaceContextData, @Input() input: TransferTenantOwnership) {
    const active = await this.currentTenant.require(ctx, 'tenant:manage');
    await this.tenants.transferOwnership(active.tenantId, active.userId, input.nextOwnerId);
    return { success: true as const };
  }
  @Mutation({ input: InviteTenantMemberSchema, output: InviteTenantMemberOutputSchema })
  async inviteMember(@Ctx() ctx: MarketplaceContextData, @Input() input: InviteTenantMember) {
    const active = await this.currentTenant.require(ctx, 'members:manage');
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + 7 * 86_400_000);
    await this.tenants.createInvite({
      tenantId: active.tenantId,
      actorUserId: active.userId,
      email: input.email,
      role: input.role,
      tokenHash: createHash('sha256').update(token).digest('hex'),
      expiresAt,
    });
    return { token, expiresAt: expiresAt.toISOString() };
  }
  @Mutation({ input: AcceptTenantInviteSchema, output: TenantOutputSchema })
  async acceptInvite(@Ctx() ctx: MarketplaceContextData, @Input() input: { token: string }) {
    const userId = await this.currentUser.requireUserId(ctx);
    const tenant = await this.tenants.acceptInvite({
      tokenHash: createHash('sha256').update(input.token).digest('hex'),
      userId,
      email: ctx.email,
      now: new Date(),
    });
    const membership = await this.tenants.findMembership(tenant.id, userId);
    if (!membership) throw new Error(`Membership was not created for accepted tenant invite ${tenant.id}`);
    return { id: tenant.id, slug: tenant.slug, name: tenant.name, type: tenant.type, status: tenant.status, role: membership.role };
  }
}
