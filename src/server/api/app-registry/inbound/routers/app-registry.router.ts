import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { ApiAccessTokenService } from '@/server/api/auth/domain/services/api-access-token.service';
import { CurrentTenantContract } from '@/server/api/tenancy/domain/contracts/current-tenant.contract';
import type { MarketplaceContextData } from '@/server/api/users/inbound/middlewares/marketplace-trpc.context';
import { AppRegistryService } from '../../domain/services/app-registry.service';

const AppLaunchInputSchema = z.object({ key: z.string().min(1).max(80) });
const AppLaunchOutputSchema = z.object({ url: z.string().url() });
const AppOutputSchema = z.object({
  key: z.string(),
  name: z.string(),
  description: z.string(),
  url: z.string(),
  requiredCapabilities: z.array(z.string()),
  enabled: z.boolean(),
});

@Router({ alias: 'apps' })
export class AppRegistryRouter {
  constructor(
    private readonly currentTenant: CurrentTenantContract,
    private readonly registry: AppRegistryService,
    private readonly accessTokens: ApiAccessTokenService,
  ) {}

  @Query({ output: AppOutputSchema.array() })
  async list(@Ctx() ctx: MarketplaceContextData) {
    const { tenantId } = await this.currentTenant.require(ctx);
    return this.registry.listForTenant(tenantId);
  }

  @Mutation({ input: AppLaunchInputSchema, output: AppLaunchOutputSchema })
  async launch(@Ctx() ctx: MarketplaceContextData, @Input() input: { key: string }) {
    const { tenantId } = await this.currentTenant.require(ctx);
    if (!ctx.externalIdentity) throw new UnauthorizedException('Authentication required');
    const apps = await this.registry.listForTenant(tenantId);
    const app = apps.find((candidate) => candidate.key === input.key && candidate.enabled);
    if (!app) throw new ForbiddenException('App is not enabled for this organization');
    const token = await this.accessTokens.signAccessToken({
      sub: ctx.externalIdentity,
      name: ctx.displayName,
      email: ctx.email,
      picture: ctx.avatarUrl ?? undefined,
    });
    const url = new URL(app.url);
    url.searchParams.set('token', token);
    url.searchParams.set('tenant', tenantId);
    return { url: url.toString() };
  }
}
