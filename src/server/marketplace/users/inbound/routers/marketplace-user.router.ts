import { ForbiddenException, Inject } from '@nestjs/common';
import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import {
  type UpdateProfileInput,
  UpdateProfileInputSchema,
} from '../../domain/dtos/marketplace-user.dto';
import { MarketplaceUserService } from '../../domain/services/marketplace-user.service';
import { MarketplaceUserFormatter } from '../formatters/marketplace-user.formatter';
import type { MarketplaceContextData } from '../middlewares/marketplace-trpc.context';
import { MarketplaceUserResponseDto } from '../response-dtos/marketplace-user.response-dto';

@Router({ alias: 'marketplaceUserRouter' })
export class MarketplaceUserRouter {
  constructor(
    @Inject(MarketplaceUserService) private readonly userService: MarketplaceUserService,
    private readonly marketplaceUserFormatter: MarketplaceUserFormatter,
  ) {}

  @Query({ output: MarketplaceUserResponseDto.MarketplaceUserResponse })
  async getMyProfile(@Ctx() ctx: MarketplaceContextData) {
    if (!ctx.auth0Id) throw new ForbiddenException('Authentication required');
    const user = await this.userService.getOrCreateUser(
      ctx.auth0Id,
      ctx.displayName,
      ctx.email,
      ctx.avatarUrl,
    );
    return this.marketplaceUserFormatter.toMarketplaceUserResponse(user);
  }

  @Mutation({
    input: UpdateProfileInputSchema,
    output: MarketplaceUserResponseDto.MarketplaceUserResponse,
  })
  async updateMyProfile(@Ctx() ctx: MarketplaceContextData, @Input() data: UpdateProfileInput) {
    if (!ctx.auth0Id) throw new ForbiddenException('Authentication required');
    const user = await this.userService.updateProfile(ctx.auth0Id, data);
    return this.marketplaceUserFormatter.toMarketplaceUserResponse(user);
  }

  @Query({ input: z.string(), output: MarketplaceUserResponseDto.SellerProfileResponse })
  async getSellerProfile(@Input() sellerId: string) {
    const seller = await this.userService.getSellerProfile(sellerId);
    return this.marketplaceUserFormatter.toSellerProfileResponse(seller);
  }
}
