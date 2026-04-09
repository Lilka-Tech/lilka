import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DeleteResult, Repository } from 'typeorm';
import { uniqueNonEmpty } from '@/server/shared/common/utils/string.utils';
import { ModelEntity } from '../entities/model.entity';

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
    @InjectRepository(ModelEntity)
    private readonly repository: Repository<ModelEntity>,
  ) {}

  async queryModels(): Promise<ModelEntity[]> {
    return this.repository.find({ relations: ['provider'] });
  }

  async queryModelById(id: string): Promise<ModelEntity | null> {
    return this.repository.findOne({ where: { id }, relations: ['provider'] });
  }

  async queryModelsByProvider(providerId: string): Promise<ModelEntity[]> {
    return this.repository.find({ where: { provider: { id: providerId } } });
  }

  async createModel(data: ModelCreateData): Promise<ModelEntity> {
    const model = this.repository.create({
      provider: { id: data.providerId } as unknown as ModelEntity['provider'],
      name: data.name,
      supportsTools: data.supportsTools ?? true,
      supportsStreaming: data.supportsStreaming ?? true,
      contextWindow: data.contextWindow,
    });

    return this.repository.save(model);
  }

  async updateModel(id: string, data: ModelUpdateData): Promise<ModelEntity | null> {
    await this.repository.update(id, data);
    return this.queryModelById(id);
  }

  async deleteModel(id: string): Promise<DeleteResult> {
    return this.repository.delete(id);
  }

  async updateCapabilities(
    id: string,
    data: ModelCapabilityData,
  ): Promise<void> {
    await this.repository.update(id, {
      openRouterId: data.openRouterId,
      inputModalities: data.inputModalities,
      outputModalities: data.outputModalities,
    });
  }

  async bulkUpdateCapabilities(updates: ModelCapabilityUpdate[]): Promise<void> {
    for (const update of updates) {
      await this.repository.update(update.id, {
        openRouterId: update.openRouterId,
        inputModalities: update.inputModalities,
        outputModalities: update.outputModalities,
      });
    }
  }

  async syncProviderModels(
    providerId: string,
    remoteModelNames: string[],
  ): Promise<ModelSyncSummary> {
    const desiredModelNames = uniqueNonEmpty(remoteModelNames);
    const desiredModelNameSet = new Set(desiredModelNames);

    return this.repository.manager.transaction(async (transactionManager) => {
      const modelIndex = await this.loadProviderModelIndex(transactionManager, providerId);

      const createUpdateResult = await this.createOrUpdateDesiredModels(
        transactionManager,
        providerId,
        desiredModelNames,
        modelIndex.byName,
      );
      const removed = await this.removeStaleModels(
        transactionManager,
        modelIndex.all,
        desiredModelNameSet,
      );

      return {
        created: createUpdateResult.created,
        removed,
        deduplicated: createUpdateResult.deduplicated,
      };
    });
  }
  private async loadProviderModelIndex(
    transactionManager: Repository<ModelEntity>['manager'],
    providerId: string,
  ): Promise<ProviderModelIndex> {
    const repository = transactionManager.getRepository(ModelEntity);
    const all = await repository.find({ where: { provider: { id: providerId } } });
    const byName = new Map<string, ModelEntity[]>();

    for (const model of all) {
      const modelsForName = byName.get(model.name) ?? [];
      modelsForName.push(model);
      byName.set(model.name, modelsForName);
    }

    return { all, byName };
  }

  private async createOrUpdateDesiredModels(
    transactionManager: Repository<ModelEntity>['manager'],
    providerId: string,
    desiredModelNames: string[],
    existingByName: Map<string, ModelEntity[]>,
  ): Promise<Pick<ModelSyncSummary, 'created' | 'deduplicated'>> {
    const repository = transactionManager.getRepository(ModelEntity);
    let created = 0;
    let deduplicated = 0;

    for (const modelName of desiredModelNames) {
      const existingModels = existingByName.get(modelName) ?? [];
      if (existingModels.length === 0) {
        await repository.save(
          repository.create({
            provider: { id: providerId } as unknown as ModelEntity['provider'],
            name: modelName,
            supportsTools: true,
            supportsStreaming: true,
          }),
        );
        created += 1;
        continue;
      }

      const [, ...duplicateModels] = existingModels;

      if (duplicateModels.length > 0) {
        await repository.delete(duplicateModels.map((model) => model.id));
        deduplicated += duplicateModels.length;
      }
    }

    return { created, deduplicated };
  }

  private async removeStaleModels(
    transactionManager: Repository<ModelEntity>['manager'],
    existingModels: ModelEntity[],
    desiredModelNameSet: Set<string>,
  ): Promise<number> {
    const staleModelIds = existingModels
      .filter((model) => !desiredModelNameSet.has(model.name))
      .map((model) => model.id);
    if (staleModelIds.length === 0) return 0;

    await transactionManager.getRepository(ModelEntity).delete(staleModelIds);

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
