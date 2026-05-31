export interface UpdateUserProfileCommand {
  displayName?: string;
  bio?: string | null;
  avatarUrl?: string | null;
}

export interface UpdateUserPreferencesCommand {
  defaultTemperature?: number;
  defaultMaxTokens?: number | null;
  defaultTopP?: number | null;
  defaultPresencePenalty?: number | null;
  defaultFrequencyPenalty?: number | null;
  defaultTimeout?: number;
  preferences?: Record<string, unknown> | null;
}
