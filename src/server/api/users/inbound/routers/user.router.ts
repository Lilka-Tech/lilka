import { ConflictException, ForbiddenException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import { UserRepository } from '../../domain/repositories/user.repository';
import { GetOrCreateUserUseCase } from '../../domain/use-cases/get-or-create-user.use-case';
import { GetSellerProfileUseCase } from '../../domain/use-cases/get-seller-profile.use-case';
import { GetUserPreferencesUseCase } from '../../domain/use-cases/get-user-preferences.use-case';
import { UpdateUserPreferencesUseCase } from '../../domain/use-cases/update-user-preferences.use-case';
import { UpdateUserProfileUseCase } from '../../domain/use-cases/update-user-profile.use-case';
import {
  type SellerProfileInput,
  SellerProfileInputSchema,
  SellerProfileResponseSchema,
  type UpdatePreferencesInput,
  UpdatePreferencesInputSchema,
  type UpdateProfileInput,
  UpdateProfileInputSchema,
  type UpdateUserMemoryInput,
  UpdateUserMemoryInputSchema,
  UserMemoryResponseSchema,
  UserMemorySnapshotSchema,
  UserPreferencesResponseSchema,
  UserResponseSchema,
} from '../dtos/user.dto';
import { toSellerProfileOutput, toUserOutput, toUserPreferencesOutput } from '../formatters/user-response.formatter';
import { toUpdateUserPreferencesCommand, toUpdateUserProfileCommand } from '../mappers/user-command.mapper';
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
    private readonly users: UserRepository,
  ) {}

  @Query({ output: UserResponseSchema })
  async getMyProfile(@Ctx() ctx: MarketplaceContextData) {
    this.logger.info('Getting user profile');
    const identity = this.requireIdentity(ctx);
    const user = await this.getOrCreateUserUseCase.execute(identity, ctx.displayName, ctx.email, ctx.avatarUrl);
    return toUserOutput(user);
  }

  @Mutation({ input: UpdateProfileInputSchema, output: UserResponseSchema })
  async updateMyProfile(@Ctx() ctx: MarketplaceContextData, @Input() data: UpdateProfileInput) {
    this.logger.info('Updating user profile');
    const identity = this.requireIdentity(ctx);
    const user = await this.updateUserProfileUseCase.execute(identity, toUpdateUserProfileCommand(data));
    return toUserOutput(user);
  }

  @Query({ input: SellerProfileInputSchema, output: SellerProfileResponseSchema })
  async getSellerProfile(@Input() sellerId: SellerProfileInput) {
    this.logger.info(`Getting seller profile id=${sellerId}`);
    const seller = await this.getSellerProfileUseCase.execute(sellerId);
    return toSellerProfileOutput(seller);
  }

  @Query({ output: UserPreferencesResponseSchema })
  async getPreferences(@Ctx() ctx: MarketplaceContextData) {
    this.logger.info('Getting user preferences');
    const identity = this.requireIdentity(ctx);
    const user = await this.getUserPreferencesUseCase.execute(identity);
    return toUserPreferencesOutput(user);
  }

  @Mutation({ input: UpdatePreferencesInputSchema, output: UserPreferencesResponseSchema })
  async updatePreferences(@Ctx() ctx: MarketplaceContextData, @Input() data: UpdatePreferencesInput) {
    this.logger.info('Updating user preferences');
    const identity = this.requireIdentity(ctx);
    const user = await this.updateUserPreferencesUseCase.execute(identity, toUpdateUserPreferencesCommand(data));
    return toUserPreferencesOutput(user);
  }

  @Query({ output: UserMemoryResponseSchema })
  async getMyMemory(@Ctx() ctx: MarketplaceContextData) {
    const identity = this.requireIdentity(ctx);
    const user = await this.getOrCreateUserUseCase.execute(identity, ctx.displayName, ctx.email, ctx.avatarUrl);
    return {
      revision: user.memoryRevision ?? 0,
      snapshot: UserMemorySnapshotSchema.parse(user.memorySnapshot ?? { profile: null, entries: [], scopeSetting: null }),
    };
  }

  @Mutation({ input: UpdateUserMemoryInputSchema, output: UserMemoryResponseSchema })
  async updateMyMemory(@Ctx() ctx: MarketplaceContextData, @Input() data: UpdateUserMemoryInput) {
    const identity = this.requireIdentity(ctx);
    const user = await this.getOrCreateUserUseCase.execute(identity, ctx.displayName, ctx.email, ctx.avatarUrl);
    if ((user.memoryRevision ?? 0) !== data.expectedRevision) throw new ConflictException('User memory revision changed; pull before pushing');
    const nextSnapshot = UserMemorySnapshotSchema.parse(data.snapshot);
    if (JSON.stringify(user.memorySnapshot) === JSON.stringify(nextSnapshot)) return { revision: user.memoryRevision ?? 0, snapshot: nextSnapshot };
    const updated = await this.users.updateMemoryIfRevision(user.id, data.expectedRevision, nextSnapshot);
    if (!updated) throw new ConflictException('User memory revision changed; pull before pushing');
    return { revision: data.expectedRevision + 1, snapshot: nextSnapshot };
  }

  private requireIdentity(ctx: MarketplaceContextData): string {
    if (!ctx.externalIdentity) throw new ForbiddenException('Authentication required');
    return ctx.externalIdentity;
  }
}
