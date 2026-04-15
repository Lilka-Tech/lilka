import type { ProviderName } from '@/server/shared/domain/enums/provider-name.enum';

export interface ProviderCreateData {
  name: ProviderName;
  baseUrl: string;
  apiKey?: string;
}

export interface ProviderUpdateData extends Partial<ProviderCreateData> {
  id: string;
}

export interface SyncAllModelsResult {
  synced: number;
  failed: Array<{ provider: string; error: string }>;
}
