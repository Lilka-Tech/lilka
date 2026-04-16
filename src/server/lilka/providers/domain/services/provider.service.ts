import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { ProviderEntity } from '../entities/provider.entity';
import type { ProviderCreateData } from '../types/provider-create-data.type';
import type { ProviderUpdateData } from '../types/provider-update-data.type';
import type { SyncAllModelsResult } from '../types/sync-all-models-result.type';
import { CreateProviderUseCase } from '../use-cases/create-provider.use-case';
import { DeleteProviderUseCase } from '../use-cases/delete-provider.use-case';
import { QueryProviderByIdUseCase } from '../use-cases/query-provider-by-id.use-case';
import { QueryProvidersUseCase } from '../use-cases/query-providers.use-case';
import { SyncAllModelsUseCase } from '../use-cases/sync-all-models.use-case';
import { UpdateProviderUseCase } from '../use-cases/update-provider.use-case';

// Re-export data types for backward compatibility (adapter/contract import from here).
export type { ProviderCreateData } from '../types/provider-create-data.type';
export type { ProviderUpdateData } from '../types/provider-update-data.type';
export type { SyncAllModelsResult } from '../types/sync-all-models-result.type';

@Injectable()
export class ProviderService {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryProvidersUseCase: QueryProvidersUseCase,
    private readonly queryProviderByIdUseCase: QueryProviderByIdUseCase,
    private readonly createProviderUseCase: CreateProviderUseCase,
    private readonly updateProviderUseCase: UpdateProviderUseCase,
    private readonly deleteProviderUseCase: DeleteProviderUseCase,
    private readonly syncAllModelsUseCase: SyncAllModelsUseCase,
  ) {}

  queryProviders(): Promise<ProviderEntity[]> {
    this.logger.info(`input=`);
    return this.queryProvidersUseCase.execute();
  }

  queryProviderById(id: string): Promise<ProviderEntity | null> {
    this.logger.info(`input=id="${id}"`);
    return this.queryProviderByIdUseCase.execute(id);
  }

  createProvider(data: ProviderCreateData): Promise<ProviderEntity> {
    this.logger.info(`input=name="${data.name}"`);
    return this.createProviderUseCase.execute(data);
  }

  updateProvider(data: ProviderUpdateData): Promise<ProviderEntity | null> {
    this.logger.info(`input=id="${data.id}"`);
    return this.updateProviderUseCase.execute(data);
  }

  deleteProvider(id: string): Promise<void> {
    this.logger.info(`input=id="${id}"`);
    return this.deleteProviderUseCase.execute(id);
  }

  syncAllModels(): Promise<SyncAllModelsResult> {
    this.logger.info(`input=`);
    return this.syncAllModelsUseCase.execute();
  }
}
