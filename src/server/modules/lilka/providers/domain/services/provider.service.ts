import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DeleteResult, Repository } from 'typeorm';
import { isLocalProvider } from '@/server/shared/common/utils/provider-classifier';
import { ModelsSeed } from '@/server/modules/lilka/models/outbound/seed/models.seed';
import { ProviderEntity } from '../entities/provider.entity';

export interface ProviderCreateData {
  name: string;
  baseUrl: string;
  apiKey?: string;
}

export interface ProviderUpdateData extends Partial<ProviderCreateData> {
  id: string;
}

@Injectable()
export class ProviderService {
  constructor(
    @InjectRepository(ProviderEntity)
    private readonly repository: Repository<ProviderEntity>,
    private readonly modelsSeed: ModelsSeed,
  ) {}

  async queryProviders(): Promise<ProviderEntity[]> {
    return this.repository.find();
  }

  async queryProviderById(id: string): Promise<ProviderEntity | null> {
    return this.repository.findOne({ where: { id } });
  }

  async createProvider(data: ProviderCreateData): Promise<ProviderEntity> {
    const provider = this.repository.create(data);
    return this.repository.save(provider);
  }

  async updateProvider(data: ProviderUpdateData): Promise<ProviderEntity | null> {
    const existingProvider = await this.queryProviderById(data.id);
    if (!existingProvider) return null;

    const apiKeyChanged = data.apiKey && data.apiKey !== existingProvider.apiKey;
    const baseUrlChanged = data.baseUrl && data.baseUrl !== existingProvider.baseUrl;
    const isLocal = isLocalProvider(existingProvider.name);
    const shouldSeedModels = apiKeyChanged || (isLocal && baseUrlChanged);

    await this.repository.update(data.id, data);
    const updatedProvider = await this.queryProviderById(data.id);

    if (shouldSeedModels && updatedProvider) {
      await this.modelsSeed.seedModels(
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

  async syncAllModels(): Promise<{ synced: number }> {
    const providers = await this.queryProviders();
    let synced = 0;

    for (const provider of providers) {
      const isLocal = isLocalProvider(provider.name);
      if (!provider.apiKey && !isLocal) continue;

      try {
        await this.modelsSeed.seedModels(
          provider.id,
          { name: provider.name, baseUrl: provider.baseUrl },
          provider.apiKey,
        );
        synced++;
      } catch {
        // skip providers that fail (e.g. offline LM Studio)
      }
    }

    return { synced };
  }

  async deleteProvider(id: string): Promise<DeleteResult> {
    return this.repository.delete(id);
  }
}
