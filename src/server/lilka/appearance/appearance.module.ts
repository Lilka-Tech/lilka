import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppearanceIconThemeEntity } from './domain/entities/appearance-icon-theme.entity';
import { AppearancePreferenceEntity } from './domain/entities/appearance-preference.entity';
import { AppearanceThemeEntity } from './domain/entities/appearance-theme.entity';
import { AppearanceRepository } from './domain/repositories/appearance.repository';
import { AppearanceService } from './domain/use-cases/appearance.service';
import { AppearanceFormatter } from './inbound/formatters/appearance.formatter';
import { AppearanceRouter } from './inbound/routers/appearance.router';

@Module({
  imports: [TypeOrmModule.forFeature([AppearanceThemeEntity, AppearanceIconThemeEntity, AppearancePreferenceEntity])],
  providers: [AppearanceRouter, AppearanceFormatter, AppearanceRepository, AppearanceService],
  exports: [AppearanceService],
})
export class AppearanceModule {}
