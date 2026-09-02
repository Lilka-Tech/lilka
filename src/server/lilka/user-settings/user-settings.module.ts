import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ModelPreferenceEntity } from './domain/entities/model-preference.entity';
import { UserSettingsEntity } from './domain/entities/user-settings.entity';
import { UserSettingsRepository } from './domain/repositories/user-settings.repository';
import { AddModelPreferenceUseCase } from './domain/use-cases/add-model-preference.use-case';
import { GetOrCreateDefaultUserSettingsUseCase } from './domain/use-cases/get-or-create-default-user-settings.use-case';
import { GetUserSettingsByIdUseCase } from './domain/use-cases/get-user-settings-by-id.use-case';
import { QueryModelPreferencesUseCase } from './domain/use-cases/query-model-preferences.use-case';
import { RemoveModelPreferenceUseCase } from './domain/use-cases/remove-model-preference.use-case';
import { UpdateUserSettingsUseCase } from './domain/use-cases/update-user-settings.use-case';
import { UserSettingsRouter } from './inbound/routers/user-settings.router';
import { ContextWindowCapMigrationSeed } from './outbound/seed/context-window-cap-migration.seed';
import { ModelPreferenceSeed } from './outbound/seed/model-preference.seed';
import { UserSettingsRecoveryMigrationSeed } from './outbound/seed/user-settings-recovery-migration.seed';
import { UserSettingsSchemaMigrationSeed } from './outbound/seed/user-settings-schema-migration.seed';
import { TranscriptionSettingsMigrationSeed } from './outbound/seed/transcription-settings-migration.seed';

@Module({
  imports: [TypeOrmModule.forFeature([UserSettingsEntity, ModelPreferenceEntity])],
  providers: [
    UserSettingsRepository,
    UserSettingsRouter,
    ModelPreferenceSeed,
    UserSettingsRecoveryMigrationSeed,
    ContextWindowCapMigrationSeed,
    UserSettingsSchemaMigrationSeed,
    TranscriptionSettingsMigrationSeed,
    GetOrCreateDefaultUserSettingsUseCase,
    GetUserSettingsByIdUseCase,
    UpdateUserSettingsUseCase,
    AddModelPreferenceUseCase,
    RemoveModelPreferenceUseCase,
    QueryModelPreferencesUseCase,
  ],
  exports: [GetOrCreateDefaultUserSettingsUseCase, UserSettingsRepository],
})
export class UserSettingsModule {}
