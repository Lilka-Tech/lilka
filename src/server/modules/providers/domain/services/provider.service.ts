import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DeleteResult, Repository } from 'typeorm';
import { ModelsSeed } from '@/server/modules/models/outbound/seed/models.seed';
import { CreateProviderInput, UpdateProviderInput } from '../../inbound/dtos/provider.dtos';
import { ProviderEntity } from '../entities/provider.entity';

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

  async createProvider(data: CreateProviderInput): Promise<ProviderEntity> {
    const provider = this.repository.create(data);
    return this.repository.save(provider);
  }

  async updateProvider(data: UpdateProviderInput): Promise<ProviderEntity | null> {
    const existingProvider = await this.queryProviderById(data.id);
    if (!existingProvider) return null;

    const shouldSeedModels = data.apiKey && data.apiKey !== existingProvider.apiKey;

    await this.repository.update(data.id, data);
    const updatedProvider = await this.queryProviderById(data.id);

    if (shouldSeedModels && updatedProvider) {
      await this.modelsSeed.seedModels(
        updatedProvider.id,
        {
          name: updatedProvider.name as any,
          baseUrl: updatedProvider.baseUrl,
        },
        updatedProvider.apiKey,
      );
    }

    return updatedProvider;
  }

  async deleteProvider(id: string): Promise<DeleteResult> {
    return this.repository.delete(id);
  }
}
