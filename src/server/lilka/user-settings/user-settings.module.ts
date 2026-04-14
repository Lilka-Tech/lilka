import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserSettingsServiceContract } from './domain/contracts/user-settings-service.contract';
import { ModelPreferenceEntity } from './domain/entities/model-preference.entity';
import { UserSettingsEntity } from './domain/entities/user-settings.entity';
import { UserSettingsRepository } from './domain/repositories/user-settings.repository';
import { UserSettingsService } from './domain/services/user-settings.service';
import { UserSettingsFormatter } from './inbound/formatters/user-settings.formatter';
import { UserSettingsRouter } from './inbound/routers/user-settings.router';
import { UserSettingsAdapter } from './outbound/adapters/user-settings.adapter';
import { ModelPreferenceSeed } from './outbound/seed/model-preference.seed';

@Module({
  imports: [TypeOrmModule.forFeature([UserSettingsEntity, ModelPreferenceEntity])],
  providers: [
    UserSettingsRepository,
    UserSettingsRouter,
    UserSettingsService,
    UserSettingsFormatter,
    ModelPreferenceSeed,
    UserSettingsAdapter,
    {
      provide: UserSettingsServiceContract,
      useClass: UserSettingsAdapter,
    },
  ],
  exports: [UserSettingsService, UserSettingsServiceContract],
})
export class UserSettingsModule {}
