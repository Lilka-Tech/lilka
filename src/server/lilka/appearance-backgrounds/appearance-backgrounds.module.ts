import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppearanceBackgroundEntity } from './domain/entities/appearance-background.entity';
import { AppearanceBackgroundRepository } from './domain/repositories/appearance-background.repository';
import {
  ActivateAppearanceBackgroundUseCase,
  DeleteAppearanceBackgroundUseCase,
  QueryActiveAppearanceBackgroundUseCase,
  QueryAppearanceBackgroundsUseCase,
  SaveAppearanceBackgroundUseCase,
} from './domain/use-cases/appearance-background.use-cases';
import { AppearanceBackgroundRouter } from './inbound/routers/appearance-background.router';
import { AppearanceBackgroundSeed } from './outbound/seed/appearance-background.seed';

@Module({
  imports: [TypeOrmModule.forFeature([AppearanceBackgroundEntity])],
  providers: [
    AppearanceBackgroundRouter,
    AppearanceBackgroundRepository,
    QueryAppearanceBackgroundsUseCase,
    QueryActiveAppearanceBackgroundUseCase,
    ActivateAppearanceBackgroundUseCase,
    SaveAppearanceBackgroundUseCase,
    DeleteAppearanceBackgroundUseCase,
    AppearanceBackgroundSeed,
  ],
})
export class AppearanceBackgroundsModule {}
