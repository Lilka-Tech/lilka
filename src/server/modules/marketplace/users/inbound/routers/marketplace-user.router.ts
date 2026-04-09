import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { ForbiddenException } from '@nestjs/common';
import {
  MarketplaceUserOutputSchema,
  SellerProfileOutputSchema,
  UpdateProfileInputSchema,
} from '../dtos/marketplace-user.dtos';
import type { UpdateProfileInput } from '@/server/shared/schemas';
import { MarketplaceUserService } from '../../domain/services/marketplace-user.service';
import type { MarketplaceContextData } from '../../../auth/marketplace-trpc.context';

@Router()
export class MarketplaceUserRouter {
  constructor(private readonly userService: MarketplaceUserService) {}

  @Query({ output: MarketplaceUserOutputSchema })
  async getMyProfile(@Ctx() ctx: MarketplaceContextData) {
    if (!ctx.auth0Id) throw new ForbiddenException('Authentication required');
    return this.userService.getOrCreateUser(
      ctx.auth0Id,
      ctx.displayName,
      ctx.email,
      ctx.avatarUrl,
    );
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
