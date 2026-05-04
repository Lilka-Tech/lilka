import { t, publicProcedure } from "../trpc-instance";
import { QueryUserSettingsInput, MutationUpdateUserSettingsInput, MutationAddModelPreferenceInput, MutationRemoveModelPreferenceInput, QueryModelPreferencesInput } from "@/server/lilka/user-settings/domain/dtos/user-settings.dto";
import { UserSettingsResponseDto } from "@/server/lilka/user-settings/inbound/response-dtos/user-settings.response-dto";

export const userSettingsRouter = t.router({
  queryUserSettings: publicProcedure
    .input(QueryUserSettingsInput)
    .output(UserSettingsResponseDto.QueryUserSettingsResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  updateUserSettings: publicProcedure
    .input(MutationUpdateUserSettingsInput)
    .output(UserSettingsResponseDto.MutationUpdateUserSettingsResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  addModelPreference: publicProcedure
    .input(MutationAddModelPreferenceInput)
    .output(UserSettingsResponseDto.MutationAddModelPreferenceResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  removeModelPreference: publicProcedure
    .input(MutationRemoveModelPreferenceInput)
    .output(UserSettingsResponseDto.MutationRemoveModelPreferenceResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  queryModelPreferences: publicProcedure
    .input(QueryModelPreferencesInput)
    .output(UserSettingsResponseDto.QueryModelPreferencesResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
