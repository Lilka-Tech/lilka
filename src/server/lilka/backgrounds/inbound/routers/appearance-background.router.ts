import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  ActivateAppearanceBackgroundUseCase,
  QueryActiveAppearanceBackgroundUseCase,
  QueryAppearanceBackgroundsUseCase,
} from '../../domain/use-cases/appearance-background.use-cases';
import {
  type AppearanceBackgroundIdInput,
  AppearanceBackgroundIdInputSchema,
  AppearanceBackgroundListResponseSchema,
  AppearanceBackgroundResponseSchema,
} from '../dtos/appearance-background.dto';

@Router()
export class AppearanceBackgroundRouter {
  constructor(
    private readonly queryAll: QueryAppearanceBackgroundsUseCase,
    private readonly queryActive: QueryActiveAppearanceBackgroundUseCase,
    private readonly activate: ActivateAppearanceBackgroundUseCase,
  ) {}

  @Query({ output: AppearanceBackgroundListResponseSchema })
  queryAppearanceBackgrounds() {
    return this.queryAll.execute();
  }

  @Query({ output: AppearanceBackgroundResponseSchema })
  queryActiveAppearanceBackground() {
    return this.queryActive.execute();
  }

  @Mutation({ input: AppearanceBackgroundIdInputSchema, output: AppearanceBackgroundResponseSchema })
  activateAppearanceBackground(@Input() input: AppearanceBackgroundIdInput) {
    return this.activate.execute(input.id);
  }
}
