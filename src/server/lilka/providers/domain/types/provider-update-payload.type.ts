import type { ProviderName } from '@/server/shared/enums/provider-name.enum';

export type ProviderUpdatePayload = {
  name?: ProviderName;
  baseUrl?: string;
  apiKey?: string;
};
