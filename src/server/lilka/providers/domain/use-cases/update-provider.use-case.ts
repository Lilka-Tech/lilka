import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ModelsSeed } from '@/server/lilka/models/outbound/seed/models.seed';
import type { ProviderEntity } from '../entities/provider.entity';
import { ProvidersRepository } from '../repositories/providers.repository';
import { ProviderClassifierService } from '../services/provider-classifier.service';
import type { ProviderUpdateData } from '../types/provider-update-data.type';
import { QueryProviderByIdUseCase } from './query-provider-by-id.use-case';

@Injectable()
export class UpdateProviderUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly providersRepository: ProvidersRepository,
    private readonly modelSync: ModelsSeed,
    private readonly queryProviderByIdUseCase: QueryProviderByIdUseCase,
  ) {
    this.logger.setContext(UpdateProviderUseCase.name);
  }

  async execute(data: ProviderUpdateData): Promise<ProviderEntity | null> {
    const existingProvider = await this.queryProviderByIdUseCase.execute(data.id);
    if (!existingProvider) return null;

    // Re-seed models whenever the apiKey changes (remote providers) or
    // whenever a local provider's baseUrl changes (e.g. LM Studio was
    // reconfigured), since either can shift the remote model catalogue.
    const apiKeyChanged = data.apiKey && data.apiKey !== existingProvider.apiKey;
    const baseUrlChanged = data.baseUrl && data.baseUrl !== existingProvider.baseUrl;
    const isLocal = ProviderClassifierService.isLocalProvider(existingProvider.name);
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

    return updatedProvider;
  }
}
