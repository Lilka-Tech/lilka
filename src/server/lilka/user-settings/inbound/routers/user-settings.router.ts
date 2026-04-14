import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type AddModelPreferenceInput,
  MutationAddModelPreferenceInput,
  MutationAddModelPreferenceOutput,
  MutationRemoveModelPreferenceInput,
  MutationRemoveModelPreferenceOutput,
  MutationUpdateUserSettingsInput,
  MutationUpdateUserSettingsOutput,
  QueryModelPreferencesInput,
  QueryModelPreferencesOutput,
  QueryUserSettingsInput,
  QueryUserSettingsOutput,
  type RemoveModelPreferenceInput,
  type UpdateUserSettingsInput,
} from '@/server/lilka/user-settings/domain/dtos/user-settings.dto';
import { AddModelPreferenceUseCase } from '../../domain/use-cases/add-model-preference.use-case';
import { GetOrCreateDefaultUserSettingsUseCase } from '../../domain/use-cases/get-or-create-default-user-settings.use-case';
import { GetUserSettingsByIdUseCase } from '../../domain/use-cases/get-user-settings-by-id.use-case';
import { QueryModelPreferencesUseCase } from '../../domain/use-cases/query-model-preferences.use-case';
import { RemoveModelPreferenceUseCase } from '../../domain/use-cases/remove-model-preference.use-case';
import { UpdateUserSettingsUseCase } from '../../domain/use-cases/update-user-settings.use-case';
import { UserSettingsFormatter } from '../formatters/user-settings.formatter';

@Router({ alias: 'userSettingsRouter' })
export class UserSettingsRouter {
  constructor(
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
    output: QueryUserSettingsOutput,
  })
  async queryUserSettings(@Input() id?: string) {
    const settings = id
      ? await this.getUserSettingsByIdUseCase.execute(id)
      : await this.getOrCreateDefaultUserSettingsUseCase.execute();
    return this.userSettingsFormatter.toDto(settings);
  }

  @Mutation({
    input: MutationUpdateUserSettingsInput,
    output: MutationUpdateUserSettingsOutput,
  })
  async updateUserSettings(@Input() data: UpdateUserSettingsInput) {
    const settings = await this.updateUserSettingsUseCase.execute(data);
    return settings ? this.userSettingsFormatter.toDto(settings) : null;
  }

  @Mutation({
    input: MutationAddModelPreferenceInput,
    output: MutationAddModelPreferenceOutput,
  })
  async addModelPreference(@Input() data: AddModelPreferenceInput) {
    const preference = await this.addModelPreferenceUseCase.execute(data);
    return this.userSettingsFormatter.toPreferenceDto(preference, data.settingsId);
  }

  @Mutation({
    input: MutationRemoveModelPreferenceInput,
    output: MutationRemoveModelPreferenceOutput,
  })
  removeModelPreference(@Input() data: RemoveModelPreferenceInput) {
    return this.removeModelPreferenceUseCase.execute(data);
  }

  @Query({
    input: QueryModelPreferencesInput,
    output: QueryModelPreferencesOutput,
  })
  async queryModelPreferences(@Input() settingsId: string) {
    const preferences = await this.queryModelPreferencesUseCase.execute(settingsId);
    return this.userSettingsFormatter.toPreferenceDtoList(preferences, settingsId);
  }
}
