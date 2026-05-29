import { ForbiddenException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { GetOrCreateUserUseCase } from '../../domain/use-cases/get-or-create-user.use-case';
import { GetSellerProfileUseCase } from '../../domain/use-cases/get-seller-profile.use-case';
import { GetUserPreferencesUseCase } from '../../domain/use-cases/get-user-preferences.use-case';
import { UpdateUserPreferencesUseCase } from '../../domain/use-cases/update-user-preferences.use-case';
import { UpdateUserProfileUseCase } from '../../domain/use-cases/update-user-profile.use-case';
import {
  SellerProfileResponseSchema,
  type UpdatePreferencesInput,
  UpdatePreferencesInputSchema,
  type UpdateProfileInput,
  UpdateProfileInputSchema,
  UserPreferencesResponseSchema,
  UserResponseSchema,
} from '../dtos/user.dto';
import type { MarketplaceContextData } from '../middlewares/marketplace-trpc.context';

@Router()
export class UserRouter {
  constructor(
    @InjectPinoLogger(UserRouter.name)
    private readonly logger: PinoLogger,
    private readonly getOrCreateUserUseCase: GetOrCreateUserUseCase,
    private readonly updateUserProfileUseCase: UpdateUserProfileUseCase,
    private readonly getSellerProfileUseCase: GetSellerProfileUseCase,
    private readonly updateUserPreferencesUseCase: UpdateUserPreferencesUseCase,
    private readonly getUserPreferencesUseCase: GetUserPreferencesUseCase,
  ) {}

  @Query({ output: UserResponseSchema })
  async getMyProfile(@Ctx() ctx: MarketplaceContextData) {
    this.logger.info('Getting user profile');
    const identity = this.requireIdentity(ctx);
    const user = await this.getOrCreateUserUseCase.execute(identity, ctx.displayName, ctx.email, ctx.avatarUrl);
    return { id: user.id, displayName: user.displayName, email: user.email, avatarUrl: user.avatarUrl, bio: user.bio };
  }

  @Mutation({ input: UpdateProfileInputSchema, output: UserResponseSchema })
  async updateMyProfile(@Ctx() ctx: MarketplaceContextData, @Input() data: UpdateProfileInput) {
    this.logger.info('Updating user profile');
    const identity = this.requireIdentity(ctx);
    const user = await this.updateUserProfileUseCase.execute(identity, data);
    return { id: user.id, displayName: user.displayName, email: user.email, avatarUrl: user.avatarUrl, bio: user.bio };
  }

  @Query({ input: z.string(), output: SellerProfileResponseSchema })
  async getSellerProfile(@Input() sellerId: string) {
    this.logger.info(`Getting seller profile id=${sellerId}`);
    return this.getSellerProfileUseCase.execute(sellerId);
  }

  @Query({ output: UserPreferencesResponseSchema })
  async getPreferences(@Ctx() ctx: MarketplaceContextData) {
    this.logger.info('Getting user preferences');
    const identity = this.requireIdentity(ctx);
    const user = await this.getUserPreferencesUseCase.execute(identity);
    return {
      toolExecutionMode: user.toolExecutionMode,
      enableStreaming: user.enableStreaming,
      defaultTemperature: user.defaultTemperature,
      defaultMaxTokens: user.defaultMaxTokens,
      defaultTopP: user.defaultTopP,
      defaultPresencePenalty: user.defaultPresencePenalty,
      defaultFrequencyPenalty: user.defaultFrequencyPenalty,
      defaultTimeout: user.defaultTimeout,
      preferences: user.preferences,
    };
  }

  @Mutation({ input: UpdatePreferencesInputSchema, output: UserPreferencesResponseSchema })
  async updatePreferences(@Ctx() ctx: MarketplaceContextData, @Input() data: UpdatePreferencesInput) {
    this.logger.info('Updating user preferences');
    const identity = this.requireIdentity(ctx);
    const user = await this.updateUserPreferencesUseCase.execute(identity, data);
    return {
      toolExecutionMode: user.toolExecutionMode,
      enableStreaming: user.enableStreaming,
      defaultTemperature: user.defaultTemperature,
      defaultMaxTokens: user.defaultMaxTokens,
      defaultTopP: user.defaultTopP,
      defaultPresencePenalty: user.defaultPresencePenalty,
      defaultFrequencyPenalty: user.defaultFrequencyPenalty,
      defaultTimeout: user.defaultTimeout,
      preferences: user.preferences,
    };
  }

  private requireIdentity(ctx: MarketplaceContextData): string {
    if (!ctx.externalIdentity) throw new ForbiddenException('Authentication required');
    return ctx.externalIdentity;
  }
}
