/**
 * Narrow shape of user settings needed by the streaming path. Matches the
 * `default*` fields read when an agent omits its own override.
 */
export interface UserSettingsDefaults {
  defaultTemperature: number;
  defaultMaxTokens?: number;
  defaultTopP?: number;
  defaultPresencePenalty?: number;
  defaultFrequencyPenalty?: number;
  defaultTimeout?: number;
}
