import type { ProviderCreateData } from './provider-create-data.type';

export type ProviderUpdateData = Partial<ProviderCreateData> & {
  id: string;
};
