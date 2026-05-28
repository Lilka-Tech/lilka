import type { ProviderAuthField } from '@/server/shared/types/ai-provider.type';

export abstract class ModelSyncContract {
  abstract seedModels(
    providerId: string,
    providerConfig: {
      name: string;
      baseUrl: string;
      authFields?: ProviderAuthField[];
    },
    apiKey?: string,
  ): Promise<void>;
}
