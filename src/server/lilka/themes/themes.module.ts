import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppearanceThemeEntity } from './domain/entities/appearance-theme.entity';
import { AppearanceThemeRepository } from './domain/repositories/appearance-theme.repository';
import { ActivateAppearanceThemeUseCase } from './domain/use-cases/activate-appearance-theme.use-case';
import { DeleteAppearanceThemeUseCase } from './domain/use-cases/delete-appearance-theme.use-case';
import { QueryActiveAppearanceThemeUseCase } from './domain/use-cases/query-active-appearance-theme.use-case';
import { QueryAppearanceThemesUseCase } from './domain/use-cases/query-appearance-themes.use-case';
import { SaveAppearanceThemeUseCase } from './domain/use-cases/save-appearance-theme.use-case';
import { AppearanceThemeRouter } from './inbound/routers/appearance-theme.router';
import { AppearanceThemeSeed } from './outbound/seed/appearance-theme.seed';
import { DefaultAppearanceThemeData } from './outbound/seed/default-appearance-theme.data';
import { LilkaDarkAppearanceThemeData } from './outbound/seed/lilka-dark-theme.data';

@Module({
  imports: [TypeOrmModule.forFeature([AppearanceThemeEntity])],
  providers: [
    AppearanceThemeRouter,
    AppearanceThemeRepository,
    QueryAppearanceThemesUseCase,
    QueryActiveAppearanceThemeUseCase,
    ActivateAppearanceThemeUseCase,
    DeleteAppearanceThemeUseCase,
    SaveAppearanceThemeUseCase,
    DefaultAppearanceThemeData,
    LilkaDarkAppearanceThemeData,
    AppearanceThemeSeed,
  ],
  exports: [SaveAppearanceThemeUseCase],
})
export class ThemesModule {}
