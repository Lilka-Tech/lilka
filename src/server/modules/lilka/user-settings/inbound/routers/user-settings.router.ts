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
} from '@/server/modules/lilka/user-settings/inbound/dtos/user-settings.dtos';
import { UserSettingsService } from '../../domain/services/user-settings.service';

@Router()
export class UserSettingsRouter {
  constructor(private readonly userSettingsService: UserSettingsService) {}

  @Query({
    input: QueryUserSettingsInput,
    output: QueryUserSettingsOutput,
  })
  queryUserSettings(@Input() id?: string) {
    return this.userSettingsService.getOrCreateUserSettings(id);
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
