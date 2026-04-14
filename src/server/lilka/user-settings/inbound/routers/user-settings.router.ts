import { Inject } from '@nestjs/common';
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
import { UserSettingsService } from '../../domain/services/user-settings.service';
import { UserSettingsFormatter } from '../formatters/user-settings.formatter';

@Router({ alias: 'userSettingsRouter' })
export class UserSettingsRouter {
  constructor(
    @Inject(UserSettingsService) private readonly userSettingsService: UserSettingsService,
    private readonly userSettingsFormatter: UserSettingsFormatter,
  ) {}

  @Query({
    input: QueryUserSettingsInput,
    output: QueryUserSettingsOutput,
  })
  async queryUserSettings(@Input() id?: string) {
    const settings = id
      ? await this.userSettingsService.getById(id)
      : await this.userSettingsService.getOrCreateDefault();
    return this.userSettingsFormatter.toDto(settings);
  }

  @Mutation({
    input: MutationUpdateUserSettingsInput,
    output: MutationUpdateUserSettingsOutput,
  })
  async updateUserSettings(@Input() data: UpdateUserSettingsInput) {
    const settings = await this.userSettingsService.updateUserSettings(data);
    return settings ? this.userSettingsFormatter.toDto(settings) : null;
  }

  @Mutation({
    input: MutationAddModelPreferenceInput,
    output: MutationAddModelPreferenceOutput,
  })
  async addModelPreference(@Input() data: AddModelPreferenceInput) {
    const preference = await this.userSettingsService.addModelPreference(data);
    return this.userSettingsFormatter.toPreferenceDto(preference, data.settingsId);
  }

  @Mutation({
    input: MutationRemoveModelPreferenceInput,
    output: MutationRemoveModelPreferenceOutput,
  })
  removeModelPreference(@Input() data: RemoveModelPreferenceInput) {
    return this.userSettingsService.removeModelPreference(data);
  }

  @Query({
    input: QueryModelPreferencesInput,
    output: QueryModelPreferencesOutput,
  })
  async queryModelPreferences(@Input() settingsId: string) {
    const preferences = await this.userSettingsService.queryModelPreferences(settingsId);
    return this.userSettingsFormatter.toPreferenceDtoList(preferences, settingsId);
  }
}
