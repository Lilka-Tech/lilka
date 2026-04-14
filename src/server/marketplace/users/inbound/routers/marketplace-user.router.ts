import { ForbiddenException, Inject } from '@nestjs/common';
import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import type { UpdateProfileInput } from '@/server/shared/domain/schemas';
import {
  MarketplaceUserOutputSchema,
  SellerProfileOutputSchema,
  UpdateProfileInputSchema,
} from '../../domain/dtos/marketplace-user.dto';
import { MarketplaceUserService } from '../../domain/services/marketplace-user.service';
import type { MarketplaceContextData } from '../middlewares/marketplace-trpc.context';

@Router({ alias: 'marketplaceUserRouter' })
export class MarketplaceUserRouter {
  constructor(
    @Inject(MarketplaceUserService) private readonly userService: MarketplaceUserService,
  ) {}

  @Query({ output: MarketplaceUserOutputSchema })
  async getMyProfile(@Ctx() ctx: MarketplaceContextData) {
    if (!ctx.auth0Id) throw new ForbiddenException('Authentication required');
    return this.userService.getOrCreateUser(ctx.auth0Id, ctx.displayName, ctx.email, ctx.avatarUrl);
  }

  @Mutation({ input: UpdateProfileInputSchema, output: MarketplaceUserOutputSchema })
  async updateMyProfile(@Ctx() ctx: MarketplaceContextData, @Input() data: UpdateProfileInput) {
    if (!ctx.auth0Id) throw new ForbiddenException('Authentication required');
    return this.userService.updateProfile(ctx.auth0Id, data);
  }

  @Query({ input: z.string(), output: SellerProfileOutputSchema })
  async getSellerProfile(@Input() sellerId: string) {
    return this.userService.getSellerProfile(sellerId);
  }
}
