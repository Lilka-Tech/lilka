import type { Result } from '@/server/shared/helpers/result.helper';
import type { ProviderEntity } from '../entities/provider.entity';
import type { ProviderCreateData, ProviderUpdateData } from '../services/provider.service';

export abstract class ProviderServiceContract {
  abstract queryProviders(): Promise<Result<ProviderEntity[]>>;
  abstract queryProviderById(id: string): Promise<Result<ProviderEntity>>;
  abstract createProvider(data: ProviderCreateData): Promise<Result<ProviderEntity>>;
  abstract updateProvider(data: ProviderUpdateData): Promise<Result<ProviderEntity>>;
  abstract deleteProvider(id: string): Promise<Result<void>>;
  abstract syncAllModels(): Promise<
    Result<{ synced: number; failed: Array<{ provider: string; error: string }> }>
  >;
}
