export abstract class ModelSyncContract {
  abstract seedModels(
    providerId: string,
    providerConfig: {
      name: string;
      baseUrl: string;
      authFields?: Array<{ target: 'header' | 'query' | 'body'; name: string; value: string; prefix?: string }>;
    },
    apiKey?: string,
  ): Promise<void>;
}
