export type RemotePreferences = {
  toolExecutionMode: string;
  enableStreaming: boolean;
  defaultTemperature: number;
  defaultMaxTokens: number | null;
  defaultTopP: number | null;
  defaultPresencePenalty: number | null;
  defaultFrequencyPenalty: number | null;
  defaultTimeout: number;
  preferences: Record<string, unknown> | null;
};

export abstract class UserSyncContract {
  abstract pullPreferences(): Promise<RemotePreferences | null>;
  abstract pushPreferences(prefs: RemotePreferences): Promise<void>;
}
