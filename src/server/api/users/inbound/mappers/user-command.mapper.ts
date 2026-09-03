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
    expectedRevision: input.expectedRevision,
    defaultTemperature: input.defaultTemperature,
    defaultTopP: input.defaultTopP,
    defaultPresencePenalty: input.defaultPresencePenalty,
    defaultFrequencyPenalty: input.defaultFrequencyPenalty,
    defaultTimeout: input.defaultTimeout,
    preferences: input.preferences,
  };
}
