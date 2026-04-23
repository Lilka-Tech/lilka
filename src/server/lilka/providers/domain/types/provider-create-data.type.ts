import type { ProviderName } from '@/server/shared/enums/provider-name.enum';

export type ProviderCreateData = {
  name: ProviderName;
  baseUrl: string;
  apiKey?: string;
};
