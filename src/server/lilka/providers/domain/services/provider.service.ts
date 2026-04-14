import { Injectable, Logger } from '@nestjs/common';
import { ModelsSeed } from '@/server/lilka/models/outbound/seed/models.seed';
import { ProviderName } from '@/server/shared/domain/enums/provider-name.enum';
import { ProviderEntity } from '../entities/provider.entity';
import { ProvidersRepository } from '../repositories/providers.repository';
import { ProviderClassifierService } from './provider-classifier.service';

export interface ProviderCreateData {
  name: ProviderName;
  baseUrl: string;
  apiKey?: string;
}

export interface ProviderUpdateData extends Partial<ProviderCreateData> {
  id: string;
}

@Injectable()
export class ProviderService {
  private readonly logger = new Logger(ProviderService.name);

  constructor(
    private readonly providersRepository: ProvidersRepository,
    private readonly modelSync: ModelsSeed,
  ) {}

  async queryProviders(): Promise<ProviderEntity[]> {
    return this.providersRepository.findAll();
  }

  async queryProviderById(id: string): Promise<ProviderEntity | null> {
    this.logger.log(`Fetching provider: ${id}`);
    return this.providersRepository.findById(id);
  }

  async createProvider(data: ProviderCreateData): Promise<ProviderEntity> {
    return this.providersRepository.create(data);
  }

  async updateProvider(data: ProviderUpdateData): Promise<ProviderEntity | null> {
    const existingProvider = await this.queryProviderById(data.id);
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
    const updatedProvider = await this.queryProviderById(id);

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

  async syncAllModels(): Promise<{
    synced: number;
    failed: Array<{ provider: string; error: string }>;
  }> {
    const providers = await this.queryProviders();
    let synced = 0;
    const failed: Array<{ provider: string; error: string }> = [];

    for (const provider of providers) {
      const isLocal = ProviderClassifierService.isLocalProvider(provider.name);
      if (!provider.apiKey && !isLocal) continue;

      try {
        await this.modelSync.seedModels(
          provider.id,
          { name: provider.name, baseUrl: provider.baseUrl },
          provider.apiKey,
        );
        synced++;
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        failed.push({ provider: provider.name, error });
      }
    }

    return { synced, failed };
  }

  async deleteProvider(id: string): Promise<void> {
    await this.providersRepository.delete(id);
  }
}
