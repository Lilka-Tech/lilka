import { Injectable } from '@nestjs/common';
import type { ProviderEntity } from '../entities/provider.entity';
import { CreateProviderUseCase } from '../use-cases/create-provider.use-case';
import { DeleteProviderUseCase } from '../use-cases/delete-provider.use-case';
import type {
  ProviderCreateData,
  ProviderUpdateData,
  SyncAllModelsResult,
} from '../use-cases/provider-data.types';
import { QueryProviderByIdUseCase } from '../use-cases/query-provider-by-id.use-case';
import { QueryProvidersUseCase } from '../use-cases/query-providers.use-case';
import { SyncAllModelsUseCase } from '../use-cases/sync-all-models.use-case';
import { UpdateProviderUseCase } from '../use-cases/update-provider.use-case';

// Re-export data types for backward compatibility (adapter/contract import from here).
export type {
  ProviderCreateData,
  ProviderUpdateData,
  SyncAllModelsResult,
} from '../use-cases/provider-data.types';

@Injectable()
export class ProviderService {
  constructor(
    private readonly queryProvidersUseCase: QueryProvidersUseCase,
    private readonly queryProviderByIdUseCase: QueryProviderByIdUseCase,
    private readonly createProviderUseCase: CreateProviderUseCase,
    private readonly updateProviderUseCase: UpdateProviderUseCase,
    private readonly deleteProviderUseCase: DeleteProviderUseCase,
    private readonly syncAllModelsUseCase: SyncAllModelsUseCase,
  ) {}

  queryProviders(): Promise<ProviderEntity[]> {
    return this.queryProvidersUseCase.execute();
  }

  queryProviderById(id: string): Promise<ProviderEntity | null> {
    return this.queryProviderByIdUseCase.execute(id);
  }

  createProvider(data: ProviderCreateData): Promise<ProviderEntity> {
    return this.createProviderUseCase.execute(data);
  }

  updateProvider(data: ProviderUpdateData): Promise<ProviderEntity | null> {
    return this.updateProviderUseCase.execute(data);
  }

  deleteProvider(id: string): Promise<void> {
    return this.deleteProviderUseCase.execute(id);
  }

  syncAllModels(): Promise<SyncAllModelsResult> {
    return this.syncAllModelsUseCase.execute();
  }
}
