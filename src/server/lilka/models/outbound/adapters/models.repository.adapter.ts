import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { EntityManager, In, Repository } from 'typeorm';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { runSerializedManagerTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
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
import { referencedModelIds } from './model-reference-guard';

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
      executionSequence: data.executionSequence,
      routerConfig: data.routerConfig,
      interactionKind: data.interactionKind ?? 'generative',
      supportsTools: data.supportsTools ?? true,
      supportsStreaming: data.supportsStreaming ?? true,
      contextWindow: data.contextWindow,
      pricePerMTokensIn: data.pricePerMTokensIn,
      pricePerMTokensOut: data.pricePerMTokensOut,
      pricePerMTokensCachedIn: data.pricePerMTokensCachedIn,
      inputModalities: data.inputModalities,
      outputModalities: data.outputModalities,
      capabilitiesManualOverride: data.capabilitiesManualOverride ?? false,
      openRouterId: data.openRouterId,
    });

    const result = await runSerializedManagerTransaction(this.repo.manager, async (manager) => {
      const repo = manager.getRepository(ModelEntity);
      if (await repo.findOneBy({ provider: { id: data.providerId }, name: data.name })) {
        throw new ConflictException('Já existe um modelo com esse nome neste provider. Selecione o modelo existente ou escolha outro nome.');
      }
      return repo.save(model);
    });
    const hydrated = await this.findById(result.id);

    this.logger.info(`Model ${result.id} created`);

    return hydrated ?? result;
  }

  async update(id: string, data: ModelUpdatePayload): Promise<void> {
    this.logger.info(`Updating model with id ${id}`);

    await runSerializedManagerTransaction(this.repo.manager, async (manager) => {
      const repo = manager.getRepository(ModelEntity);
      const current = await repo.findOne({ where: { id: id as UUID }, relations: ['provider'] });
      if (!current) throw new NotFoundException('Modelo não encontrado. Atualize a lista.');
      if (data.name !== undefined && data.name !== current.name && current.provider) {
        const collision = await repo.findOneBy({ provider: { id: current.provider.id }, name: data.name });
        if (collision && collision.id !== id)
          throw new ConflictException('Já existe um modelo com esse nome neste provider. Escolha outro nome. Nenhum recurso foi alterado.');
      }
      await repo.update(id as UUID, data);
    });

    this.logger.info(`Model with id ${id} updated`);
  }

  async delete(id: string): Promise<void> {
    this.logger.info(`Deleting model with id ${id}`);

    await runSerializedManagerTransaction(this.repo.manager, async (manager) => {
      if ((await referencedModelIds(manager, [id], false)).has(id)) {
        throw new ConflictException(
          'Este modelo ainda está referenciado por agentes, preferências, Harness ou uma execução ativa. Atualize essas referências antes de excluir.',
        );
      }
      await manager.getRepository(ModelEntity).delete(id);
    });

    this.logger.info(`Model with id ${id} deleted`);
  }

  async updateCapabilities(id: string, data: ModelCapabilityData): Promise<void> {
    this.logger.info(`Updating capabilities for model ${id}`);

    await this.repo.update(id as UUID, {
      openRouterId: data.openRouterId,
      ...(data.inputModalities !== undefined ? { inputModalities: data.inputModalities } : {}),
      ...(data.outputModalities !== undefined ? { outputModalities: data.outputModalities } : {}),
      ...(data.interactionKind !== undefined ? { interactionKind: data.interactionKind } : {}),
      ...(data.supportsTools !== undefined ? { supportsTools: data.supportsTools } : {}),
      ...(data.supportsStreaming !== undefined ? { supportsStreaming: data.supportsStreaming } : {}),
      ...(data.pricePerMTokensIn != null ? { pricePerMTokensIn: data.pricePerMTokensIn } : {}),
      ...(data.pricePerMTokensOut != null ? { pricePerMTokensOut: data.pricePerMTokensOut } : {}),
      ...(data.pricePerMTokensCachedIn != null ? { pricePerMTokensCachedIn: data.pricePerMTokensCachedIn } : {}),
    });

    this.logger.info(`Capabilities for model ${id} updated`);
  }

  async runInTransaction<T>(fn: (txRepo: ModelTransactionalRepository) => Promise<T>): Promise<T> {
    this.logger.info('Starting transaction');

    const result = await runSerializedManagerTransaction(this.repo.manager, async (manager: EntityManager) => {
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
              interactionKind: data.interactionKind ?? 'generative',
              inputModalities: data.inputModalities,
              outputModalities: data.outputModalities,
              capabilitiesManualOverride: data.capabilitiesManualOverride ?? false,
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
          if (ids.length === 0) return 0;
          const referenced = await referencedModelIds(manager, ids, true);
          const removable = ids.filter((id) => !referenced.has(id));
          if (!removable.length) return 0;
          return (await innerRepo.delete(removable)).affected ?? 0;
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
