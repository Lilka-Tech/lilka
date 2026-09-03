import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { ModelSyncContract } from '../contracts/model-sync.contract';
import type { ProviderEntity } from '../entities/provider.entity';
import { ProvidersRepository, type ProviderUpdateData } from '../repositories/providers.repository';
import { ProviderClassifier } from '../services/provider-classifier.service';
import { QueryProviderByIdUseCase } from './query-provider-by-id.use-case';

@Injectable()
export class UpdateProviderUseCase {
  constructor(
    @InjectPinoLogger(UpdateProviderUseCase.name)
    private readonly logger: PinoLogger,
    private readonly providersRepository: ProvidersRepository,
    private readonly modelSync: ModelSyncContract,
    private readonly queryProviderByIdUseCase: QueryProviderByIdUseCase,
  ) {}

  async execute(data: ProviderUpdateData): Promise<ProviderEntity | null> {
    this.logger.info(`Updating provider: ${data.id}`);
    const existingProvider = await this.queryProviderByIdUseCase.execute(data.id);
    if (!existingProvider) return null;

    const apiKeyChanged = data.apiKey && data.apiKey !== existingProvider.apiKey;
    const authFieldsChanged = data.authFields && JSON.stringify(data.authFields) !== JSON.stringify(existingProvider.authFields ?? []);
    const baseUrlChanged = data.baseUrl && data.baseUrl !== existingProvider.baseUrl;
    const isLocal = ProviderClassifier.isLocal(existingProvider.name);
    const isKnown = ProviderClassifier.isKnown(existingProvider.name);
    const shouldSeedModels = isKnown && (apiKeyChanged || authFieldsChanged || (isLocal && baseUrlChanged));

    const { id, ...payload } = data;
    const configuredLocally = Boolean(data.apiKey || data.authFields?.some((field) => field.value) || (isLocal && data.baseUrl));
    await this.providersRepository.update(id, { ...payload, ...(configuredLocally ? { configurationRequired: false } : {}) });
    const updatedProvider = await this.queryProviderByIdUseCase.execute(id);

    if (data.billingMode === ProviderBillingMode.LOCAL) {
      await this.modelSync.clearPricing(id);
    }

    if (shouldSeedModels && updatedProvider) {
      await this.modelSync.seedModels(
        updatedProvider.id,
        {
          name: updatedProvider.name,
          baseUrl: updatedProvider.baseUrl,
          authFields: updatedProvider.authFields,
        },
        updatedProvider.apiKey,
      );
    }

    this.logger.info(`Completed updating provider: ${data.id}`);
    return updatedProvider;
  }
}
