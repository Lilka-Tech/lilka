import type { UpdateUserPreferencesCommand, UpdateUserProfileCommand } from '../../domain/dtos/user.commands';
import type { UpdatePreferencesInput, UpdateProfileInput } from '../dtos/user.dto';

export function toUpdateUserProfileCommand(input: UpdateProfileInput): UpdateUserProfileCommand {
  return {
    displayName: input.displayName,
    bio: input.bio,
    avatarUrl: input.avatarUrl,
  };
}

export function toUpdateUserPreferencesCommand(input: UpdatePreferencesInput): UpdateUserPreferencesCommand {
  return {
    defaultTemperature: input.defaultTemperature,
    defaultMaxTokens: input.defaultMaxTokens,
    defaultTopP: input.defaultTopP,
    defaultPresencePenalty: input.defaultPresencePenalty,
    defaultFrequencyPenalty: input.defaultFrequencyPenalty,
    defaultTimeout: input.defaultTimeout,
    preferences: input.preferences,
  };
}
