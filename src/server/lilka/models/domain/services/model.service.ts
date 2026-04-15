import { Injectable } from '@nestjs/common';
import { StringHelper } from '@/server/shared/domain/helpers/string.helper';
import { ModelEntity } from '../entities/model.entity';
import { PinoLogger } from 'nestjs-pino';
import {
  ModelsRepository,
  type ModelTransactionalRepository,
} from '../repositories/models.repository';

export interface ModelCreateData {
  providerId: string;
  name: string;
  type?: string;
  supportsTools?: boolean;
  supportsStreaming?: boolean;
  contextWindow?: number;
}

export interface ModelUpdateData {
  name?: string;
  type?: string;
}

export interface ModelCapabilityData {
  openRouterId: string;
  inputModalities: string[];
  outputModalities: string[];
}

export interface ModelCapabilityUpdate extends ModelCapabilityData {
  id: string;
}

@Injectable()
export class ModelService {
  constructor(
    private readonly logger: PinoLogger,
    private readonly modelsRepository: ModelsRepository,
    private readonly stringHelper: StringHelper,
  ) {
    this.logger.setContext(ModelService.name);}

  async queryModels(): Promise<ModelEntity[]> {
    this.logger.info('Querying all models');
    const models = await this.modelsRepository.findAll();
    this.logger.info(`Found ${models.length} models`);
    return models;
  }

  async queryModelById(id: string): Promise<ModelEntity | null> {
    this.logger.info(`Querying model by id: ${id}`);
    const model = await this.modelsRepository.findById(id);
    this.logger.info(model ? `Found model: ${model.name}` : `Model not found: ${id}`);
    return model;
  }

  async queryModelsByProvider(providerId: string): Promise<ModelEntity[]> {
    this.logger.info(`Querying models for provider: ${providerId}`);
    return this.modelsRepository.findByProvider(providerId);
  }

  async queryModelsByIds(ids: string[]): Promise<ModelEntity[]> {
    this.logger.info(`Querying models by ids: ${ids.length}`);
    return this.modelsRepository.findByIds(ids);
  }

  async createModel(data: ModelCreateData): Promise<ModelEntity> {
    this.logger.info(`Creating model: ${data.name} for provider: ${data.providerId}`);
    const model = await this.modelsRepository.create({
      providerId: data.providerId,
      name: data.name,
      supportsTools: data.supportsTools,
      supportsStreaming: data.supportsStreaming,
      contextWindow: data.contextWindow,
    });
    this.logger.info(`Model created: ${model.id}`);
    return model;
  }

  async updateModel(id: string, data: ModelUpdateData): Promise<ModelEntity | null> {
    this.logger.info(`Updating model: ${id}`);
    await this.modelsRepository.update(id, data);
    this.logger.info(`Model ${id} updated`);
    return this.queryModelById(id);
  }

  async deleteModel(id: string): Promise<void> {
    this.logger.info(`Deleting model: ${id}`);
    await this.modelsRepository.delete(id);
    this.logger.info(`Model ${id} deleted`);
  }

  async updateCapabilities(id: string, data: ModelCapabilityData): Promise<void> {
    await this.modelsRepository.updateCapabilities(id, data);
  }

  async bulkUpdateCapabilities(updates: ModelCapabilityUpdate[]): Promise<void> {
    await Promise.all(
      updates.map((update) =>
        this.modelsRepository.updateCapabilities(update.id, {
          openRouterId: update.openRouterId,
          inputModalities: update.inputModalities,
          outputModalities: update.outputModalities,
        }),
      ),
    );
  }

  async syncProviderModels(
    providerId: string,
    remoteModelNames: string[],
  ): Promise<ModelSyncSummary> {
    const desiredModelNames = this.stringHelper.uniqueNonEmpty(remoteModelNames);
    const desiredModelNameSet = new Set(desiredModelNames);

    return this.modelsRepository.runInTransaction(async (txRepo) => {
      const modelIndex = await this.loadProviderModelIndex(txRepo, providerId);

      const createUpdateResult = await this.createOrUpdateDesiredModels(
        txRepo,
        providerId,
        desiredModelNames,
        modelIndex.byName,
      );
      const removed = await this.removeStaleModels(txRepo, modelIndex.all, desiredModelNameSet);

      return {
        created: createUpdateResult.created,
        removed,
        deduplicated: createUpdateResult.deduplicated,
      };
    });
  }

  private async loadProviderModelIndex(
    txRepo: ModelTransactionalRepository,
    providerId: string,
  ): Promise<ProviderModelIndex> {
    const all = await txRepo.findByProvider(providerId);
    const byName = new Map<string, ModelEntity[]>();

    for (const model of all) {
      const modelsForName = byName.get(model.name) ?? [];
      modelsForName.push(model);
      byName.set(model.name, modelsForName);
    }

    return { all, byName };
  }

  private async createOrUpdateDesiredModels(
    txRepo: ModelTransactionalRepository,
    providerId: string,
    desiredModelNames: string[],
    existingByName: Map<string, ModelEntity[]>,
  ): Promise<Pick<ModelSyncSummary, 'created' | 'deduplicated'>> {
    let created = 0;
    let deduplicated = 0;

    for (const modelName of desiredModelNames) {
      const existingModels = existingByName.get(modelName) ?? [];
      if (existingModels.length === 0) {
        await txRepo.createAndSave({
          providerId,
          name: modelName,
          supportsTools: true,
          supportsStreaming: true,
        });
        created += 1;
        continue;
      }

      const [, ...duplicateModels] = existingModels;

      if (duplicateModels.length > 0) {
        await txRepo.deleteByIds(duplicateModels.map((model) => model.id));
        deduplicated += duplicateModels.length;
      }
    }

    return { created, deduplicated };
  }

  private async removeStaleModels(
    txRepo: ModelTransactionalRepository,
    existingModels: ModelEntity[],
    desiredModelNameSet: Set<string>,
  ): Promise<number> {
    const staleModelIds = existingModels
      .filter((model) => !desiredModelNameSet.has(model.name))
      .map((model) => model.id);
    if (staleModelIds.length === 0) return 0;

    await txRepo.deleteByIds(staleModelIds);

    return staleModelIds.length;
  }
}

interface ModelSyncSummary {
  created: number;
  removed: number;
  deduplicated: number;
}
interface ProviderModelIndex {
  all: ModelEntity[];
  byName: Map<string, ModelEntity[]>;
}
