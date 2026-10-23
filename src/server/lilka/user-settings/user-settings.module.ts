import { ProviderEntity } from '../providers/domain/entities/provider.entity';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IdentityLinkEntity } from './domain/entities/identity-link.entity';
import { ModelPreferenceEntity } from './domain/entities/model-preference.entity';
import { UserSettingsEntity } from './domain/entities/user-settings.entity';
import { IdentityLinkRepository } from './domain/repositories/identity-link.repository';
import { UserSettingsRepository } from './domain/repositories/user-settings.repository';
import { AddModelPreferenceUseCase } from './domain/use-cases/add-model-preference.use-case';
import { GetOrCreateDefaultUserSettingsUseCase } from './domain/use-cases/get-or-create-default-user-settings.use-case';
import { GetUserSettingsByIdUseCase } from './domain/use-cases/get-user-settings-by-id.use-case';
import { QueryModelPreferencesUseCase } from './domain/use-cases/query-model-preferences.use-case';
import { RemoveModelPreferenceUseCase } from './domain/use-cases/remove-model-preference.use-case';
import { UpdateUserSettingsUseCase } from './domain/use-cases/update-user-settings.use-case';
import { DesktopTrpcContext } from './inbound/middlewares/desktop-trpc.context';
import { UserSettingsRouter } from './inbound/routers/user-settings.router';
import { AuthorIdentityMigrationSeed } from './outbound/seed/author-identity-migration.seed';
import { ContextWindowCapMigrationSeed } from './outbound/seed/context-window-cap-migration.seed';
import { FileViewPreferenceMigrationSeed } from './outbound/seed/file-view-preference-migration.seed';
import { IdentityLinkMigrationSeed } from './outbound/seed/identity-link-migration.seed';
import { InterfaceLanguageMigrationSeed } from './outbound/seed/interface-language-migration.seed';
import { ModelPreferenceSeed } from './outbound/seed/model-preference.seed';
import { OnboardingCompletionMigrationSeed } from './outbound/seed/onboarding-completion-migration.seed';
import { TranscriptionSettingsMigrationSeed } from './outbound/seed/transcription-settings-migration.seed';
import { UserSettingsRecoveryMigrationSeed } from './outbound/seed/user-settings-recovery-migration.seed';
import { UserSettingsSchemaMigrationSeed } from './outbound/seed/user-settings-schema-migration.seed';

@Module({
  imports: [TypeOrmModule.forFeature([UserSettingsEntity, ModelPreferenceEntity, IdentityLinkEntity, ProviderEntity])],
  providers: [
    UserSettingsRepository,
    IdentityLinkRepository,
    UserSettingsRouter,
    DesktopTrpcContext,
    ModelPreferenceSeed,
    UserSettingsRecoveryMigrationSeed,
    ContextWindowCapMigrationSeed,
    UserSettingsSchemaMigrationSeed,
    TranscriptionSettingsMigrationSeed,
    AuthorIdentityMigrationSeed,
    IdentityLinkMigrationSeed,
    InterfaceLanguageMigrationSeed,
    FileViewPreferenceMigrationSeed,
    OnboardingCompletionMigrationSeed,
    GetOrCreateDefaultUserSettingsUseCase,
    GetUserSettingsByIdUseCase,
    UpdateUserSettingsUseCase,
    AddModelPreferenceUseCase,
    RemoveModelPreferenceUseCase,
    QueryModelPreferencesUseCase,
  ],
  exports: [GetOrCreateDefaultUserSettingsUseCase, UserSettingsRepository, IdentityLinkRepository, DesktopTrpcContext],
})
export class UserSettingsModule {}
