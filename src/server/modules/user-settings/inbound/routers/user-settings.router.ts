import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type AddModelPreferenceInput,
  MutationAddModelPreference,
  MutationRemoveModelPreference,
  MutationUpdateUserSettings,
  QueryModelPreferences,
  QueryUserSettings,
  type RemoveModelPreferenceInput,
  type UpdateUserSettingsInput,
} from '@/server/modules/user-settings/inbound/dtos/user-settings.dtos';
import { UserSettingsService } from '../../domain/services/user-settings.service';

@Router()
export class UserSettingsRouter {
  constructor(private readonly userSettingsService: UserSettingsService) {}

  @Query({
    input: QueryUserSettings.input,
    output: QueryUserSettings.output,
  })
  queryUserSettings(@Input() id?: string) {
    return this.userSettingsService.queryUserSettings(id);
  }

  @Mutation({
    input: MutationUpdateUserSettings.input,
    output: MutationUpdateUserSettings.output,
  })
  updateUserSettings(@Input() data: UpdateUserSettingsInput) {
    return this.userSettingsService.updateUserSettings(data);
  }

  @Mutation({
    input: MutationAddModelPreference.input,
    output: MutationAddModelPreference.output,
  })
  addModelPreference(@Input() data: AddModelPreferenceInput) {
    return this.userSettingsService.addModelPreference(data);
  }

  @Mutation({
    input: MutationRemoveModelPreference.input,
    output: MutationRemoveModelPreference.output,
  })
  removeModelPreference(@Input() data: RemoveModelPreferenceInput) {
    return this.userSettingsService.removeModelPreference(data);
  }

  @Query({
    input: QueryModelPreferences.input,
    output: QueryModelPreferences.output,
  })
  queryModelPreferences(@Input() settingsId: string) {
    return this.userSettingsService.queryModelPreferences(settingsId);
  }
}
