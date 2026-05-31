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
    return this.saveAppearanceIconUseCase.execute(input);
  }

  @Mutation({ input: AppearanceIconIdInputSchema, output: AppearanceIconResponseSchema })
  async activateAppearanceIcon(@Input() input: AppearanceIconIdInput) {
    return this.activateAppearanceIconUseCase.execute(input.id);
  }

  @Mutation({ input: AppearanceIconIdInputSchema, output: DeleteAppearanceIconResponseSchema })
  async deleteAppearanceIcon(@Input() input: AppearanceIconIdInput) {
    await this.deleteAppearanceIconUseCase.execute(input.id);
    return { success: true };
  }

  @Query({ input: ResolveAppearanceIconsInputSchema, output: ResolvedAppearanceIconListResponseSchema })
  async resolveAppearanceIcons(@Input() input: ResolveAppearanceIconsInput) {
    return this.resolveAppearanceIconsUseCase.execute(input);
  }
}
