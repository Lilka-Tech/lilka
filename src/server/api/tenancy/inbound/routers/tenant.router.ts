import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import { CurrentApiUserContract } from '../../../shared/contracts/api-request-context.contract';
import type { MarketplaceContextData } from '../../../users/inbound/middlewares/marketplace-trpc.context';
import { TenantRepository } from '../../domain/repositories/tenant.repository';
import { CreateOrganizationSchema, TenantOutputSchema } from '../dtos/tenant.dto';

@Router({ alias: 'tenants' })
export class TenantRouter {
  constructor(
    private currentUser: CurrentApiUserContract,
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

  @Mutation({ input: CreateOrganizationSchema, output: TenantOutputSchema })
  async createOrganization(@Ctx() ctx: MarketplaceContextData, @Input() input: { name: string }) {
    const userId = await this.currentUser.requireUserId(ctx);
    const tenant = await this.tenants.createOrganization(userId, input.name);
    return { id: tenant.id, slug: tenant.slug, name: tenant.name, type: tenant.type, status: tenant.status, role: 'owner' as const };
  }
}
