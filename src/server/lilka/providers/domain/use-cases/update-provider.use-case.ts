import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ModelSyncContract } from '../contracts/model-sync.contract';
import type { ProviderEntity } from '../entities/provider.entity';
import { ProvidersRepository } from '../repositories/providers.repository';
import { ProviderClassifier } from '../services/provider-classifier.service';
import type { ProviderUpdateData } from '../types/provider-update-data.type';
import { QueryProviderByIdUseCase } from './query-provider-by-id.use-case';

@Injectable()
export class UpdateProviderUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly providersRepository: ProvidersRepository,
    @Inject(ModelSyncContract) private readonly modelSync: ModelSyncContract,
    private readonly queryProviderByIdUseCase: QueryProviderByIdUseCase,
  ) {}

  async execute(data: ProviderUpdateData): Promise<ProviderEntity | null> {
    this.logger.info(`Updating provider: ${data.id}`);
    const existingProvider = await this.queryProviderByIdUseCase.execute(data.id);
    if (!existingProvider) return null;

    // Re-seed models whenever the apiKey changes (remote providers) or
    // whenever a local provider's baseUrl changes (e.g. LM Studio was
    // reconfigured), since either can shift the remote model catalogue.
    const apiKeyChanged = data.apiKey && data.apiKey !== existingProvider.apiKey;
    const baseUrlChanged = data.baseUrl && data.baseUrl !== existingProvider.baseUrl;
    const isLocal = ProviderClassifier.isLocal(existingProvider.name);
    const shouldSeedModels = apiKeyChanged || (isLocal && baseUrlChanged);

    const { id, ...payload } = data;
    await this.providersRepository.update(id, payload);
    const updatedProvider = await this.queryProviderByIdUseCase.execute(id);

    if (shouldSeedModels && updatedProvider) {
      await this.modelSync.seedModels(
        updatedProvider.id,
        {
          name: updatedProvider.name,
          baseUrl: updatedProvider.baseUrl,
        },
        updatedProvider.apiKey,
      );
    }

    this.logger.info(`Completed updating provider: ${data.id}`);
    return updatedProvider;
  }
}
