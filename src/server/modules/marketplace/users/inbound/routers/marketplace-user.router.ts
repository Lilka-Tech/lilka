import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import {
  MarketplaceUserOutputSchema,
  SellerProfileOutputSchema,
  UpdateProfileInputSchema,
} from '../dtos/marketplace-user.dtos';
import type { UpdateProfileInput } from '@/server/shared/schemas';
import { MarketplaceUserService } from '../../domain/services/marketplace-user.service';

@Router()
export class MarketplaceUserRouter {
  constructor(private readonly userService: MarketplaceUserService) {}

  @Query({ output: MarketplaceUserOutputSchema })
  async getMyProfile(
    @Input()
    authData: {
      auth0Id: string;
      displayName: string;
      email: string;
      avatarUrl: string | null;
    },
  ) {
    return this.userService.getOrCreateUser(
      authData.auth0Id,
      authData.displayName,
      authData.email,
      authData.avatarUrl,
    );
  }

  @Mutation({ input: UpdateProfileInputSchema, output: MarketplaceUserOutputSchema })
  async updateMyProfile(@Input('auth0Id') auth0Id: string, @Input() data: UpdateProfileInput) {
    return this.userService.updateProfile(auth0Id, data);
  }

  @Query({ input: z.string(), output: SellerProfileOutputSchema })
  async getSellerProfile(@Input() sellerId: string) {
    return this.userService.getSellerProfile(sellerId);
  }
}
