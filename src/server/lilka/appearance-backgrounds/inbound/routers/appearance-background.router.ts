import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  ActivateAppearanceBackgroundUseCase,
  DeleteAppearanceBackgroundUseCase,
  QueryActiveAppearanceBackgroundUseCase,
  QueryAppearanceBackgroundsUseCase,
  SaveAppearanceBackgroundUseCase,
} from '../../domain/use-cases/appearance-background.use-cases';
import {
  type AppearanceBackgroundIdInput,
  AppearanceBackgroundIdInputSchema,
  AppearanceBackgroundListResponseSchema,
  AppearanceBackgroundResponseSchema,
  DeleteAppearanceBackgroundResponseSchema,
  type SaveAppearanceBackgroundInput,
  SaveAppearanceBackgroundInputSchema,
} from '../dtos/appearance-background.dto';

@Router()
export class AppearanceBackgroundRouter {
  constructor(
    private readonly queryAll: QueryAppearanceBackgroundsUseCase,
    private readonly queryActive: QueryActiveAppearanceBackgroundUseCase,
    private readonly activate: ActivateAppearanceBackgroundUseCase,
    private readonly save: SaveAppearanceBackgroundUseCase,
    private readonly remove: DeleteAppearanceBackgroundUseCase,
  ) {}

  @Query({ output: AppearanceBackgroundListResponseSchema })
  queryAppearanceBackgrounds() {
    return this.queryAll.execute();
  }

  @Query({ output: AppearanceBackgroundResponseSchema })
  queryActiveAppearanceBackground() {
    return this.queryActive.execute();
  }

  @Mutation({ input: SaveAppearanceBackgroundInputSchema, output: AppearanceBackgroundResponseSchema })
  saveAppearanceBackground(@Input() input: SaveAppearanceBackgroundInput) {
    return this.save.execute(input);
  }

  @Mutation({ input: AppearanceBackgroundIdInputSchema, output: AppearanceBackgroundResponseSchema })
  activateAppearanceBackground(@Input() input: AppearanceBackgroundIdInput) {
    return this.activate.execute(input.id);
  }

  @Mutation({ input: AppearanceBackgroundIdInputSchema, output: DeleteAppearanceBackgroundResponseSchema })
  async deleteAppearanceBackground(@Input() input: AppearanceBackgroundIdInput) {
    await this.remove.execute(input.id);
    return { success: true };
  }
}
