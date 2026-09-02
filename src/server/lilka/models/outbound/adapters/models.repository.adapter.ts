import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { EntityManager, In, Repository } from 'typeorm';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { ModelEntity } from '../../domain/entities/model.entity';
import {
  AccountModelSyncData,
  ModelCapabilityData,
  ModelCreatePayload,
  ModelsRepository,
  ModelTransactionalRepository,
  ModelUpdatePayload,
} from '../../domain/repositories/models.repository';

@Injectable()
export class ModelsRepositoryAdapter implements ModelsRepository {
  constructor(
    @InjectRepository(ModelEntity)
    private readonly repo: Repository<ModelEntity>,
    @InjectRepository(ProviderEntity)
    private readonly providerRepo: Repository<ProviderEntity>,
    @InjectPinoLogger(ModelsRepository.name)
    private readonly logger: PinoLogger,
  ) {}

  async findAll(): Promise<ModelEntity[]> {
    this.logger.info('Querying all models');

    const models = await this.repo.find({ relations: ['provider'] });

    this.logger.info(`Found ${models.length} models`);

    return models;
  }

  async findById(id: string): Promise<ModelEntity | null> {
    this.logger.info(`Querying model with id ${id}`);

    const model = await this.repo.findOne({ where: { id: id as UUID }, relations: ['provider'] });

    this.logger.info(`Model with id ${id} ${model ? 'found' : 'not found'}`);

    return model;
  }

  async findByProvider(providerId: string): Promise<ModelEntity[]> {
    this.logger.info(`Querying models by provider ${providerId}`);

    const models = await this.repo.find({ where: { provider: { id: providerId as UUID } }, relations: ['provider'] });

    this.logger.info(`Found ${models.length} models for provider ${providerId}`);

    return models;
  }

  async findByIds(ids: string[]): Promise<ModelEntity[]> {
    this.logger.info(`Querying models by ${ids.length} ids`);

    if (ids.length === 0) return [];

    const models = await this.repo.find({ where: { id: In(ids as UUID[]) }, relations: ['provider'] });

    this.logger.info(`Found ${models.length} models`);

    return models;
  }

  async create(data: ModelCreatePayload): Promise<ModelEntity> {
    this.logger.info(`Creating model with name ${data.name}`);

    const model = this.repo.create({
      provider: { id: data.providerId } as ModelEntity['provider'],
      name: data.name,
      supportsTools: data.supportsTools ?? true,
      supportsStreaming: data.supportsStreaming ?? true,
      contextWindow: data.contextWindow,
      pricePerMTokensIn: data.pricePerMTokensIn,
      pricePerMTokensOut: data.pricePerMTokensOut,
      pricePerMTokensCachedIn: data.pricePerMTokensCachedIn,
      inputModalities: data.inputModalities,
      outputModalities: data.outputModalities,
      openRouterId: data.openRouterId,
    });

    const result = await this.repo.save(model);
    const hydrated = await this.findById(result.id);

    this.logger.info(`Model ${result.id} created`);

    return hydrated ?? result;
  }

  async update(id: string, data: ModelUpdatePayload): Promise<void> {
    this.logger.info(`Updating model with id ${id}`);

    await this.repo.update(id as UUID, data);

    this.logger.info(`Model with id ${id} updated`);
  }

  async delete(id: string): Promise<void> {
    this.logger.info(`Deleting model with id ${id}`);

    await this.repo.delete(id as UUID);

    this.logger.info(`Model with id ${id} deleted`);
  }

  async updateCapabilities(id: string, data: ModelCapabilityData): Promise<void> {
    this.logger.info(`Updating capabilities for model ${id}`);

    await this.repo.update(id as UUID, {
      openRouterId: data.openRouterId,
      inputModalities: data.inputModalities,
      outputModalities: data.outputModalities,
      ...(data.pricePerMTokensIn != null ? { pricePerMTokensIn: data.pricePerMTokensIn } : {}),
      ...(data.pricePerMTokensOut != null ? { pricePerMTokensOut: data.pricePerMTokensOut } : {}),
      ...(data.pricePerMTokensCachedIn != null ? { pricePerMTokensCachedIn: data.pricePerMTokensCachedIn } : {}),
    });

    this.logger.info(`Capabilities for model ${id} updated`);
  }

  async runInTransaction<T>(fn: (txRepo: ModelTransactionalRepository) => Promise<T>): Promise<T> {
    this.logger.info('Starting transaction');

    const result = await this.repo.manager.transaction(async (manager: EntityManager) => {
      const innerRepo = manager.getRepository(ModelEntity);
      const txRepo: ModelTransactionalRepository = {
        async findByProvider(providerId: string) {
          return innerRepo.find({ where: { provider: { id: providerId as UUID } } });
        },
        async createAndSave(data: ModelCreatePayload) {
          return innerRepo.save(
            innerRepo.create({
              provider: { id: data.providerId } as ModelEntity['provider'],
              name: data.name,
              supportsTools: data.supportsTools ?? true,
              supportsStreaming: data.supportsStreaming ?? true,
              contextWindow: data.contextWindow,
              pricePerMTokensIn: data.pricePerMTokensIn,
              pricePerMTokensOut: data.pricePerMTokensOut,
              pricePerMTokensCachedIn: data.pricePerMTokensCachedIn,
            }),
          );
        },
        async deleteByIds(ids: string[]) {
          if (ids.length === 0) return;
          await innerRepo.delete(ids);
        },
      };
      return fn(txRepo);
    });

    this.logger.info('Transaction completed');

    return result;
  }

  async findByNameWithProvider(name: string): Promise<ModelEntity | null> {
    this.logger.info(`Querying model by name ${name}`);

    const result = await this.repo.findOne({
      where: { name },
      relations: ['provider'],
    });

    this.logger.info(`Model with name ${name} ${result ? 'found' : 'not found'}`);

    return result;
  }

  async clearPricingByProvider(providerId: string): Promise<void> {
    await this.repo
      .createQueryBuilder()
      .update(ModelEntity)
      .set({ pricePerMTokensIn: null, pricePerMTokensOut: null, pricePerMTokensCachedIn: null })
      .where('providerId = :providerId', { providerId })
      .execute();
  }

  async syncAccountProviderModels(providerName: string, baseUrl: string, models: AccountModelSyncData[]): Promise<void> {
    if (models.length === 0) return;

    this.logger.info(`Syncing ${models.length} account models for provider ${providerName}`);

    let provider = await this.providerRepo.findOne({ where: { name: providerName } });
    if (!provider) {
      provider = await this.providerRepo.save(
        this.providerRepo.create({
          name: providerName,
          baseUrl,
          billingMode: ProviderBillingMode.SUBSCRIPTION,
        }),
      );
      this.logger.info(`Created OAuth account provider ${providerName}`);
    } else if (provider.baseUrl !== baseUrl || provider.billingMode !== ProviderBillingMode.SUBSCRIPTION) {
      await this.providerRepo.update(provider.id, { baseUrl, billingMode: ProviderBillingMode.SUBSCRIPTION });
      provider.baseUrl = baseUrl;
      provider.billingMode = ProviderBillingMode.SUBSCRIPTION;
    }

    const existing = await this.repo.find({ where: { provider: { id: provider.id as UUID } }, relations: ['provider'] });
    const existingByName = new Map(existing.map((model) => [model.name, model]));

    for (const accountModel of models) {
      const current = existingByName.get(accountModel.id);
      const data = {
        provider: { id: provider.id } as ModelEntity['provider'],
        name: accountModel.id,
        supportsTools: accountModel.supportsTools ?? true,
        supportsStreaming: accountModel.supportsStreaming ?? true,
        contextWindow: accountModel.contextWindow ?? undefined,
      };

      if (!current) {
        await this.repo.save(this.repo.create(data));
        continue;
      }

      await this.repo.update(current.id, {
        supportsTools: data.supportsTools,
        supportsStreaming: data.supportsStreaming,
        contextWindow: data.contextWindow,
      });
    }

    this.logger.info(`Account models for provider ${providerName} synced`);
  }
}
