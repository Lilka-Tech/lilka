import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppearanceIconEntity } from './domain/entities/appearance-icon.entity';
import { AppearanceIconRepository } from './domain/repositories/appearance-icon.repository';
import { ActivateAppearanceIconUseCase } from './domain/use-cases/activate-appearance-icon.use-case';
import { DeleteAppearanceIconUseCase } from './domain/use-cases/delete-appearance-icon.use-case';
import { QueryActiveAppearanceIconUseCase } from './domain/use-cases/query-active-appearance-icon.use-case';
import { QueryAppearanceIconsUseCase } from './domain/use-cases/query-appearance-icons.use-case';
import { ResolveAppearanceIconsUseCase } from './domain/use-cases/resolve-appearance-icons.use-case';
import { SaveAppearanceIconUseCase } from './domain/use-cases/save-appearance-icon.use-case';
import { AppearanceIconRouter } from './inbound/routers/appearance-icon.router';
import { AppearanceIconSeed } from './outbound/seed/appearance-icon.seed';
import { DefaultAppearanceIconData } from './outbound/seed/default-appearance-icon.data';

@Module({
  imports: [TypeOrmModule.forFeature([AppearanceIconEntity])],
  providers: [
    AppearanceIconRouter,
    AppearanceIconRepository,
    QueryAppearanceIconsUseCase,
    QueryActiveAppearanceIconUseCase,
    ActivateAppearanceIconUseCase,
    DeleteAppearanceIconUseCase,
    ResolveAppearanceIconsUseCase,
    SaveAppearanceIconUseCase,
    DefaultAppearanceIconData,
    AppearanceIconSeed,
  ],
  exports: [SaveAppearanceIconUseCase],
})
export class IconsModule {}
