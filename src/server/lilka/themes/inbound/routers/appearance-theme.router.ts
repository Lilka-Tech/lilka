import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { TRPCError } from '@trpc/server';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { ActivateAppearanceThemeUseCase } from '../../domain/use-cases/activate-appearance-theme.use-case';
import { DeleteAppearanceThemeUseCase } from '../../domain/use-cases/delete-appearance-theme.use-case';
import { QueryActiveAppearanceThemeUseCase } from '../../domain/use-cases/query-active-appearance-theme.use-case';
import { QueryAppearanceThemesUseCase } from '../../domain/use-cases/query-appearance-themes.use-case';
import { SaveAppearanceThemeUseCase } from '../../domain/use-cases/save-appearance-theme.use-case';
import type { AppearanceThemeIdInput, SaveAppearanceThemeInput } from '../dtos/appearance-theme.dto';
import {
  AppearanceThemeIdInputSchema,
  AppearanceThemeListResponseSchema,
  AppearanceThemeResponseSchema,
  DeleteAppearanceThemeResponseSchema,
  SaveAppearanceThemeInputSchema,
} from '../dtos/appearance-theme.dto';

@Router()
export class AppearanceThemeRouter {
  constructor(
    private readonly queryAppearanceThemesUseCase: QueryAppearanceThemesUseCase,
    private readonly queryActiveAppearanceThemeUseCase: QueryActiveAppearanceThemeUseCase,
    private readonly activateAppearanceThemeUseCase: ActivateAppearanceThemeUseCase,
    private readonly deleteAppearanceThemeUseCase: DeleteAppearanceThemeUseCase,
    private readonly saveAppearanceThemeUseCase: SaveAppearanceThemeUseCase,
  ) {}

  @Query({ output: AppearanceThemeListResponseSchema })
  async queryAppearanceThemes() {
    return this.queryAppearanceThemesUseCase.execute();
  }

  @Query({ output: AppearanceThemeResponseSchema })
  async queryActiveAppearanceTheme() {
    return this.queryActiveAppearanceThemeUseCase.execute();
  }

  @Mutation({ input: SaveAppearanceThemeInputSchema, output: AppearanceThemeResponseSchema })
  async saveAppearanceTheme(@Input() input: SaveAppearanceThemeInput) {
    return this.saveAppearanceThemeUseCase.execute(input).catch(throwAppearanceError);
  }

  @Mutation({ input: AppearanceThemeIdInputSchema, output: AppearanceThemeResponseSchema })
  async activateAppearanceTheme(@Input() input: AppearanceThemeIdInput) {
    return this.activateAppearanceThemeUseCase.execute(input.id).catch(throwAppearanceError);
  }

  @Mutation({ input: AppearanceThemeIdInputSchema, output: DeleteAppearanceThemeResponseSchema })
  async deleteAppearanceTheme(@Input() input: AppearanceThemeIdInput) {
    await this.deleteAppearanceThemeUseCase.execute(input.id, input.expectedMarketplaceId).catch(throwAppearanceError);
    return { success: true };
  }
}

function throwAppearanceError(error: unknown): never {
  if (error instanceof BadRequestException) throw new TRPCError({ code: 'BAD_REQUEST', message: error.message, cause: error });
  if (error instanceof ConflictException) throw new TRPCError({ code: 'CONFLICT', message: error.message, cause: error });
  if (error instanceof ForbiddenException) throw new TRPCError({ code: 'FORBIDDEN', message: error.message, cause: error });
  if (error instanceof NotFoundException) throw new TRPCError({ code: 'NOT_FOUND', message: error.message, cause: error });
  throw error;
}
