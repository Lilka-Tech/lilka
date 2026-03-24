import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ModelPreferenceEntity } from './domain/entities/model-preference.entity';
import { UserSettingsEntity } from './domain/entities/user-settings.entity';
import { UserSettingsService } from './domain/services/user-settings.service';
import { UserSettingsRouter } from './inbound/routers/user-settings.router';
import { ModelPreferenceSeed } from './outbound/seed/model-preference.seed';

@Module({
  imports: [TypeOrmModule.forFeature([UserSettingsEntity, ModelPreferenceEntity])],
  providers: [UserSettingsRouter, UserSettingsService, ModelPreferenceSeed],
  exports: [UserSettingsService],
})
export class UserSettingsModule {}
