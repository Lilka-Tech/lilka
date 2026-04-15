export type UserSettingsUpdatePayload = {
  toolExecutionMode?: 'auto' | 'manual';
  enableStreaming?: boolean;
  defaultTemperature?: number;
  defaultMaxTokens?: number;
  defaultTopP?: number;
  defaultPresencePenalty?: number;
  defaultFrequencyPenalty?: number;
  defaultTimeout?: number;
};
