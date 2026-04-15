import type { ProviderName } from '@/server/shared/domain/enums/provider-name.enum';

export type ProviderUpdatePayload = {
  name?: ProviderName;
  baseUrl?: string;
  apiKey?: string;
};
