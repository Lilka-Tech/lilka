import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type AddModelPreferenceInput,
  MutationAddModelPreferenceInput,
  MutationRemoveModelPreferenceInput,
  MutationUpdateUserSettingsInput,
  QueryModelPreferencesInput,
  QueryUserSettingsInput,
  type RemoveModelPreferenceInput,
  type UpdateUserSettingsInput,
} from '@/server/lilka/user-settings/domain/dtos/user-settings.dto';
import { RouterHelper } from '@/server/shared/helpers/router.helper';
import { AddModelPreferenceUseCase } from '../../domain/use-cases/add-model-preference.use-case';
import { GetOrCreateDefaultUserSettingsUseCase } from '../../domain/use-cases/get-or-create-default-user-settings.use-case';
import { GetUserSettingsByIdUseCase } from '../../domain/use-cases/get-user-settings-by-id.use-case';
import { QueryModelPreferencesUseCase } from '../../domain/use-cases/query-model-preferences.use-case';
import { RemoveModelPreferenceUseCase } from '../../domain/use-cases/remove-model-preference.use-case';
import { UpdateUserSettingsUseCase } from '../../domain/use-cases/update-user-settings.use-case';
import { UserSettingsFormatter } from '../formatters/user-settings.formatter';
import { UserSettingsResponseDto } from '../response-dtos/user-settings.response-dto';

@Router({ alias: 'userSettingsRouter' })
export class UserSettingsRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly getOrCreateDefaultUserSettingsUseCase: GetOrCreateDefaultUserSettingsUseCase,
    private readonly getUserSettingsByIdUseCase: GetUserSettingsByIdUseCase,
    private readonly updateUserSettingsUseCase: UpdateUserSettingsUseCase,
    private readonly addModelPreferenceUseCase: AddModelPreferenceUseCase,
    private readonly removeModelPreferenceUseCase: RemoveModelPreferenceUseCase,
    private readonly queryModelPreferencesUseCase: QueryModelPreferencesUseCase,
    private readonly userSettingsFormatter: UserSettingsFormatter,
  ) {}

  @Query({
    input: QueryUserSettingsInput,
    output: UserSettingsResponseDto.QueryUserSettingsResponse,
  })
  async queryUserSettings(@Input() id?: string) {
    return RouterHelper.executeWithLogs(this.logger, { id }, async () => {
      const settings = id ? await this.getUserSettingsByIdUseCase.execute(id) : await this.getOrCreateDefaultUserSettingsUseCase.execute();
      return this.userSettingsFormatter.toUserSettingsResponse(settings);
    });
  }

  @Mutation({
    input: MutationUpdateUserSettingsInput,
    output: UserSettingsResponseDto.MutationUpdateUserSettingsResponse,
  })
  async updateUserSettings(@Input() data: UpdateUserSettingsInput) {
    return RouterHelper.executeWithLogs(this.logger, data, async () => {
      const settings = await this.updateUserSettingsUseCase.execute(data);
      return settings ? this.userSettingsFormatter.toUserSettingsResponse(settings) : null;
    });
  }

  @Mutation({
    input: MutationAddModelPreferenceInput,
    output: UserSettingsResponseDto.MutationAddModelPreferenceResponse,
  })
  async addModelPreference(@Input() data: AddModelPreferenceInput) {
    return RouterHelper.executeWithLogs(this.logger, data, async () => {
      const preference = await this.addModelPreferenceUseCase.execute(data);
      return this.userSettingsFormatter.toModelPreferenceResponse(preference, data.settingsId);
    });
  }

  @Mutation({
    input: MutationRemoveModelPreferenceInput,
    output: UserSettingsResponseDto.MutationRemoveModelPreferenceResponse,
  })
  async removeModelPreference(@Input() data: RemoveModelPreferenceInput) {
    return RouterHelper.executeWithLogs(this.logger, data, async () => {
      return this.removeModelPreferenceUseCase.execute(data);
    });
  }

  @Query({
    input: QueryModelPreferencesInput,
    output: UserSettingsResponseDto.QueryModelPreferencesResponse,
  })
  async queryModelPreferences(@Input() settingsId: string) {
    return RouterHelper.executeWithLogs(this.logger, { settingsId }, async () => {
      const preferences = await this.queryModelPreferencesUseCase.execute(settingsId);
      return this.userSettingsFormatter.toModelPreferenceListResponse(preferences, settingsId);
    });
  }
}
