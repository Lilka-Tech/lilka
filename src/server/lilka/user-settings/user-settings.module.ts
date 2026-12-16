import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProviderEntity } from '../providers/domain/entities/provider.entity';
import { IdentityLinkEntity } from './domain/entities/identity-link.entity';
import { ModelPreferenceEntity } from './domain/entities/model-preference.entity';
import { UserSettingsEntity } from './domain/entities/user-settings.entity';
import { IdentityLinkRepository } from './domain/repositories/identity-link.repository';
import { UserSettingsRepository } from './domain/repositories/user-settings.repository';
import { ModelTierResolverService } from './domain/services/model-tier-resolver.service';
import { UserConfigFileService } from './domain/services/user-config-file.service';
import { AddModelPreferenceUseCase } from './domain/use-cases/add-model-preference.use-case';
import { GetOrCreateDefaultUserSettingsUseCase } from './domain/use-cases/get-or-create-default-user-settings.use-case';
import { GetUserSettingsByIdUseCase } from './domain/use-cases/get-user-settings-by-id.use-case';
import { QueryModelPreferencesUseCase } from './domain/use-cases/query-model-preferences.use-case';
import { RemoveModelPreferenceUseCase } from './domain/use-cases/remove-model-preference.use-case';
import { UpdateUserSettingsUseCase } from './domain/use-cases/update-user-settings.use-case';
import { DesktopTrpcContext } from './inbound/middlewares/desktop-trpc.context';
import { UserSettingsRouter } from './inbound/routers/user-settings.router';
import { ModelPreferenceSeed } from './outbound/seed/model-preference.seed';

@Module({
  imports: [TypeOrmModule.forFeature([UserSettingsEntity, ModelPreferenceEntity, IdentityLinkEntity, ProviderEntity])],
  providers: [
    UserSettingsRepository,
    IdentityLinkRepository,
    UserSettingsRouter,
    DesktopTrpcContext,
    ModelPreferenceSeed,
    GetOrCreateDefaultUserSettingsUseCase,
    GetUserSettingsByIdUseCase,
    UpdateUserSettingsUseCase,
    AddModelPreferenceUseCase,
    RemoveModelPreferenceUseCase,
    QueryModelPreferencesUseCase,
    UserConfigFileService,
    ModelTierResolverService,
  ],
  exports: [
    GetOrCreateDefaultUserSettingsUseCase,
    UpdateUserSettingsUseCase,
    UserSettingsRepository,
    IdentityLinkRepository,
    DesktopTrpcContext,
    UserConfigFileService,
    ModelTierResolverService,
  ],
})
export class UserSettingsModule {}
