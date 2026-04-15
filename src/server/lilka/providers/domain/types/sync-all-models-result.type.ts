export type SyncAllModelsResult = {
  synced: number;
  failed: Array<{ provider: string; error: string }>;
};
