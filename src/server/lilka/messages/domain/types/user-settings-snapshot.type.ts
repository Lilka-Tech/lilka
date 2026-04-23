/**
 * Local read-only projection of UserSettings used by the messages module.
 * Only the scalar AI-generation defaults and the timeout are consumed.
 */
export interface UserSettingsSnapshot {
  id: string;
  defaultTemperature: number;
  defaultMaxTokens?: number;
  defaultTopP?: number;
  defaultPresencePenalty?: number;
  defaultFrequencyPenalty?: number;
  defaultTimeout: number;
}
