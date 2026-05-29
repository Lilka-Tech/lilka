import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserSyncContract } from './domain/contracts/user-sync.contract';
import { ModelPreferenceEntity } from './domain/entities/model-preference.entity';
import { UserSettingsEntity } from './domain/entities/user-settings.entity';
import { UserSettingsRepository } from './domain/repositories/user-settings.repository';
import { AddModelPreferenceUseCase } from './domain/use-cases/add-model-preference.use-case';
import { GetOrCreateDefaultUserSettingsUseCase } from './domain/use-cases/get-or-create-default-user-settings.use-case';
import { GetUserSettingsByIdUseCase } from './domain/use-cases/get-user-settings-by-id.use-case';
import { QueryModelPreferencesUseCase } from './domain/use-cases/query-model-preferences.use-case';
import { RemoveModelPreferenceUseCase } from './domain/use-cases/remove-model-preference.use-case';
import { SyncUserPreferencesUseCase } from './domain/use-cases/sync-user-preferences.use-case';
import { UpdateUserSettingsUseCase } from './domain/use-cases/update-user-settings.use-case';
import { UserSettingsRouter } from './inbound/routers/user-settings.router';
import { UserSyncApiAdapter } from './outbound/adapters/user-sync-api.adapter';
import { ModelPreferenceSeed } from './outbound/seed/model-preference.seed';

@Module({
  imports: [TypeOrmModule.forFeature([UserSettingsEntity, ModelPreferenceEntity])],
  providers: [
    UserSettingsRepository,
    UserSettingsRouter,
    ModelPreferenceSeed,
    GetOrCreateDefaultUserSettingsUseCase,
    GetUserSettingsByIdUseCase,
    UpdateUserSettingsUseCase,
    AddModelPreferenceUseCase,
    RemoveModelPreferenceUseCase,
    QueryModelPreferencesUseCase,
    SyncUserPreferencesUseCase,
    { provide: UserSyncContract, useClass: UserSyncApiAdapter },
  ],
  exports: [
    GetOrCreateDefaultUserSettingsUseCase,
    GetUserSettingsByIdUseCase,
    UpdateUserSettingsUseCase,
    AddModelPreferenceUseCase,
    RemoveModelPreferenceUseCase,
    QueryModelPreferencesUseCase,
    SyncUserPreferencesUseCase,
  ],
})
export class UserSettingsModule {}
