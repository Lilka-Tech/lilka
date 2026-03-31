import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DeleteResult, Repository } from 'typeorm';
import { CreateModelInput, UpdateModelInput } from '../../inbound/dtos/model.dtos';
import { ModelEntity } from '../entities/model.entity';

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

  async createModel(data: CreateModelInput): Promise<ModelEntity> {
    const model = this.repository.create({
      provider: { id: data.providerId } as unknown as ModelEntity['provider'],
      name: data.name,
      supportsTools: data.supportsTools ?? true,
      supportsStreaming: data.supportsStreaming ?? true,
      contextWindow: data.contextWindow,
      inputPricePerToken: data.inputPricePerToken,
      outputPricePerToken: data.outputPricePerToken,
    });

    return this.repository.save(model);
  }

  async updateModel(id: string, data: UpdateModelInput): Promise<ModelEntity | null> {
    await this.repository.update(id, data);
    return this.queryModelById(id);
  }

  async deleteModel(id: string): Promise<DeleteResult> {
    return this.repository.delete(id);
  }

  async syncProviderModels(
    providerId: string,
    remoteModelNames: string[],
  ): Promise<ModelSyncSummary> {
    const desiredModelNames = this.uniqueNonEmpty(remoteModelNames);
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
        updated: createUpdateResult.updated,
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
  ): Promise<Pick<ModelSyncSummary, 'created' | 'updated' | 'deduplicated'>> {
    const repository = transactionManager.getRepository(ModelEntity);
    let created = 0;
    let updated = 0;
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

      const [primaryModel, ...duplicateModels] = existingModels;
      const wasUpdated = await this.applyDefaultCapabilitiesIfNeeded(repository, primaryModel);
      if (wasUpdated) updated += 1;

      if (duplicateModels.length > 0) {
        await repository.delete(duplicateModels.map((model) => model.id));
        deduplicated += duplicateModels.length;
      }
    }

    return { created, updated, deduplicated };
  }

  private async applyDefaultCapabilitiesIfNeeded(
    repository: Repository<ModelEntity>,
    model: ModelEntity,
  ): Promise<boolean> {
    const nextSupportsTools = true;
    const nextSupportsStreaming = true;
    const hasChanges =
      model.supportsTools !== nextSupportsTools ||
      model.supportsStreaming !== nextSupportsStreaming;

    if (!hasChanges) return false;

    await repository.update(model.id, {
      supportsTools: nextSupportsTools,
      supportsStreaming: nextSupportsStreaming,
    });

    return true;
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

  private uniqueNonEmpty(values: string[]): string[] {
    return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
  }
}

interface ModelSyncSummary {
  created: number;
  updated: number;
  removed: number;
  deduplicated: number;
}
interface ProviderModelIndex {
  all: ModelEntity[];
  byName: Map<string, ModelEntity[]>;
}
