export abstract class ModelSyncContract {
  abstract seedModels(providerId: string, providerConfig: { name: string; baseUrl: string }, apiKey?: string): Promise<void>;
}
