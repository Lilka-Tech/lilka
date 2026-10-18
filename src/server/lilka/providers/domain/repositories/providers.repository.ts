import type { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { type ProviderAuthField, type ProviderCredential, ProviderEntity } from '../entities/provider.entity';

export type ProviderCreateData = {
  name: ProviderEntity['name'];
  baseUrl: string;
  apiKey?: string;
  credentials?: ProviderCredential[];
  authFields?: ProviderAuthField[];
  configurationRequired?: boolean;
  billingMode?: ProviderBillingMode;
};

export type ProviderUpdateData = Partial<ProviderCreateData> & { id: string };
export type ProviderUpdatePayload = Omit<Partial<ProviderCreateData>, 'apiKey'> & { apiKey?: string | null };

export abstract class ProvidersRepository {
  abstract findAll(): Promise<ProviderEntity[]>;
  abstract findById(id: string): Promise<ProviderEntity | null>;
  abstract create(data: ProviderCreateData): Promise<ProviderEntity>;
  abstract updateIfUnchanged(id: string, expected: ProviderEntity, data: ProviderUpdatePayload): Promise<void>;
  abstract update(id: string, data: ProviderUpdatePayload): Promise<void>;
  abstract delete(id: string): Promise<void>;
}
