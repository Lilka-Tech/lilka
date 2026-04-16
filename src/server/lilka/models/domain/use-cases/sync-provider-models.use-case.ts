import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { StringHelper } from '@/server/shared/helpers/string.helper';
import { ModelEntity } from '../entities/model.entity';
import { ModelsRepository } from '../repositories/models.repository';
import type { ModelSyncSummary } from '../types/model.type';
import type { ModelTransactionalRepository } from '../types/model-transactional-repository.type';
import type { ProviderModelIndex } from '../types/provider-model-index.type';

@Injectable()
export class SyncProviderModelsUseCase {
  constructor(
    private readonly modelsRepository: ModelsRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(providerId: string, remoteModelNames: string[]): Promise<ModelSyncSummary> {
    this.logger.info(`input=${JSON.stringify({ providerId, remoteModelCount: remoteModelNames.length })}`);
    try {
      const desiredModelNames = StringHelper.uniqueNonEmpty(remoteModelNames);
      const desiredModelNameSet = new Set(desiredModelNames);

      const result = await this.modelsRepository.runInTransaction(async (txRepo) => {
        const modelIndex = await this.loadProviderModelIndex(txRepo, providerId);

        const createUpdateResult = await this.createOrUpdateDesiredModels(txRepo, providerId, desiredModelNames, modelIndex.byName);
        const removed = await this.removeStaleModels(txRepo, modelIndex.all, desiredModelNameSet);

        return {
          created: createUpdateResult.created,
          removed,
          deduplicated: createUpdateResult.deduplicated,
        };
      });
      this.logger.info(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }

  private async loadProviderModelIndex(txRepo: ModelTransactionalRepository, providerId: string): Promise<ProviderModelIndex> {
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

  private async removeStaleModels(txRepo: ModelTransactionalRepository, existingModels: ModelEntity[], desiredModelNameSet: Set<string>): Promise<number> {
    const staleModelIds = existingModels.filter((model) => !desiredModelNameSet.has(model.name)).map((model) => model.id);
    if (staleModelIds.length === 0) return 0;

    await txRepo.deleteByIds(staleModelIds);

    return staleModelIds.length;
  }
}
