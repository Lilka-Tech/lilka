import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { TRPCError } from '@trpc/server';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { ActivateAppearanceIconUseCase } from '../../domain/use-cases/activate-appearance-icon.use-case';
import { DeleteAppearanceIconUseCase } from '../../domain/use-cases/delete-appearance-icon.use-case';
import { QueryActiveAppearanceIconUseCase } from '../../domain/use-cases/query-active-appearance-icon.use-case';
import { QueryAppearanceIconsUseCase } from '../../domain/use-cases/query-appearance-icons.use-case';
import { ResolveAppearanceIconsUseCase } from '../../domain/use-cases/resolve-appearance-icons.use-case';
import { SaveAppearanceIconUseCase } from '../../domain/use-cases/save-appearance-icon.use-case';
import type { AppearanceIconIdInput, ResolveAppearanceIconsInput, SaveAppearanceIconInput } from '../dtos/appearance-icon.dto';
import {
  AppearanceIconIdInputSchema,
  AppearanceIconListResponseSchema,
  AppearanceIconResponseSchema,
  DeleteAppearanceIconResponseSchema,
  ResolveAppearanceIconsInputSchema,
  ResolvedAppearanceIconListResponseSchema,
  SaveAppearanceIconInputSchema,
} from '../dtos/appearance-icon.dto';

@Router()
export class AppearanceIconRouter {
  constructor(
    private readonly queryAppearanceIconsUseCase: QueryAppearanceIconsUseCase,
    private readonly queryActiveAppearanceIconUseCase: QueryActiveAppearanceIconUseCase,
    private readonly activateAppearanceIconUseCase: ActivateAppearanceIconUseCase,
    private readonly deleteAppearanceIconUseCase: DeleteAppearanceIconUseCase,
    private readonly resolveAppearanceIconsUseCase: ResolveAppearanceIconsUseCase,
    private readonly saveAppearanceIconUseCase: SaveAppearanceIconUseCase,
  ) {}

  @Query({ output: AppearanceIconListResponseSchema })
  async queryAppearanceIcons() {
    return this.queryAppearanceIconsUseCase.execute();
  }

  @Query({ output: AppearanceIconResponseSchema })
  async queryActiveAppearanceIcon() {
    return this.queryActiveAppearanceIconUseCase.execute();
  }

  @Mutation({ input: SaveAppearanceIconInputSchema, output: AppearanceIconResponseSchema })
  async saveAppearanceIcon(@Input() input: SaveAppearanceIconInput) {
    return this.saveAppearanceIconUseCase.execute(input).catch(throwAppearanceError);
  }

  @Mutation({ input: AppearanceIconIdInputSchema, output: AppearanceIconResponseSchema })
  async activateAppearanceIcon(@Input() input: AppearanceIconIdInput) {
    return this.activateAppearanceIconUseCase.execute(input.id).catch(throwAppearanceError);
  }

  @Mutation({ input: AppearanceIconIdInputSchema, output: DeleteAppearanceIconResponseSchema })
  async deleteAppearanceIcon(@Input() input: AppearanceIconIdInput) {
    await this.deleteAppearanceIconUseCase.execute(input.id, input.expectedMarketplaceId).catch(throwAppearanceError);
    return { success: true };
  }

  @Query({ input: ResolveAppearanceIconsInputSchema, output: ResolvedAppearanceIconListResponseSchema })
  async resolveAppearanceIcons(@Input() input: ResolveAppearanceIconsInput) {
    return this.resolveAppearanceIconsUseCase.execute(input);
  }
}

function throwAppearanceError(error: unknown): never {
  if (error instanceof BadRequestException) throw new TRPCError({ code: 'BAD_REQUEST', message: error.message, cause: error });
  if (error instanceof ConflictException) throw new TRPCError({ code: 'CONFLICT', message: error.message, cause: error });
  if (error instanceof ForbiddenException) throw new TRPCError({ code: 'FORBIDDEN', message: error.message, cause: error });
  if (error instanceof NotFoundException) throw new TRPCError({ code: 'NOT_FOUND', message: error.message, cause: error });
  throw error;
}
