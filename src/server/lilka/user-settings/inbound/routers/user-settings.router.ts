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

@Router({ alias: 'userSettingsRouter' })
export class UserSettingsRouter {
  constructor(
    @Inject(UserSettingsService) private readonly userSettingsService: UserSettingsService,
  ) {}

  @Query({
    input: QueryUserSettingsInput,
    output: QueryUserSettingsOutput,
  })
  queryUserSettings(@Input() id?: string) {
    return id
      ? this.userSettingsService.getById(id)
      : this.userSettingsService.getOrCreateDefault();
  }

  @Mutation({
    input: MutationUpdateUserSettingsInput,
    output: MutationUpdateUserSettingsOutput,
  })
  updateUserSettings(@Input() data: UpdateUserSettingsInput) {
    return this.userSettingsService.updateUserSettings(data);
  }

  @Mutation({
    input: MutationAddModelPreferenceInput,
    output: MutationAddModelPreferenceOutput,
  })
  addModelPreference(@Input() data: AddModelPreferenceInput) {
    return this.userSettingsService.addModelPreference(data);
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
  queryModelPreferences(@Input() settingsId: string) {
    return this.userSettingsService.queryModelPreferences(settingsId);
  }
}
