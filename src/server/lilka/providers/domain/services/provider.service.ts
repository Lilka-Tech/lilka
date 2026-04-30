import { ForbiddenException, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { ProviderCreateData, ProviderUpdateData, SyncAllModelsResult } from '../dtos/provider.dto';
import type { ProviderEntity } from '../entities/provider.entity';
import { CreateProviderUseCase } from '../use-cases/create-provider.use-case';
import { DeleteProviderUseCase } from '../use-cases/delete-provider.use-case';
import { QueryProviderByIdUseCase } from '../use-cases/query-provider-by-id.use-case';
import { QueryProvidersUseCase } from '../use-cases/query-providers.use-case';
import { SyncAllModelsUseCase } from '../use-cases/sync-all-models.use-case';
import { UpdateProviderUseCase } from '../use-cases/update-provider.use-case';
import { ProviderClassifier } from './provider-classifier.service';

export type { ProviderCreateData, ProviderUpdateData, SyncAllModelsResult } from '../dtos/provider.dto';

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

  async deleteProvider(id: string): Promise<void> {
    this.logger.info(`input=id="${id}"`);
    const provider = await this.queryProviderByIdUseCase.execute(id);
    if (provider && ProviderClassifier.isKnown(provider.name)) {
      throw new ForbiddenException('System providers cannot be deleted');
    }

    return this.deleteProviderUseCase.execute(id);
  }

  syncAllModels(): Promise<SyncAllModelsResult> {
    this.logger.info(`input=`);
    return this.syncAllModelsUseCase.execute();
  }
}
