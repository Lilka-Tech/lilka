import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { StringHelper } from '@/server/shared/helpers/string.helper';
import type { ModelEntity } from '../entities/model.entity';
import { ModelsRepository, type ModelTransactionalRepository } from '../repositories/models.repository';
import { classifyModelProfile } from '../services/model-kind-classifier';

export type ModelSyncSummary = {
  created: number;
  removed: number;
  deduplicated: number;
};

type ProviderModelIndex = {
  all: ModelEntity[];
  byName: Map<string, ModelEntity[]>;
};

@Injectable()
export class SyncProviderModelsUseCase {
  constructor(
    @InjectPinoLogger(SyncProviderModelsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly modelsRepository: ModelsRepository,
  ) {}

  async execute(providerId: string, remoteModelNames: string[], providerName?: string): Promise<ModelSyncSummary> {
    this.logger.info(`Syncing ${remoteModelNames.length} models for provider ${providerId}`);

    const desiredModelNames = StringHelper.uniqueNonEmpty(remoteModelNames);
    const desiredModelNameSet = new Set(desiredModelNames);

    const result = await this.modelsRepository.runInTransaction(async (txRepo) => {
      const modelIndex = await this.loadProviderModelIndex(txRepo, providerId);

      const createUpdateResult = await this.createOrUpdateDesiredModels(txRepo, providerId, desiredModelNames, modelIndex.byName, providerName);
      const removed = await this.removeStaleModels(txRepo, modelIndex.all, desiredModelNameSet);

      return {
        created: createUpdateResult.created,
        removed,
        deduplicated: createUpdateResult.deduplicated,
      };
    });

    this.logger.info(`Sync completed for provider ${providerId}: created=${result.created} removed=${result.removed} deduplicated=${result.deduplicated}`);

    return result;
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
    providerName?: string,
  ): Promise<Pick<ModelSyncSummary, 'created' | 'deduplicated'>> {
    let created = 0;
    let deduplicated = 0;

    for (const modelName of desiredModelNames) {
      const existingModels = existingByName.get(modelName) ?? [];
      if (existingModels.length === 0) {
        const profile = classifyModelProfile(modelName, providerName);
        await txRepo.createAndSave({
          providerId,
          name: modelName,
          interactionKind: profile.interactionKind,
          inputModalities: profile.inputModalities,
          outputModalities: profile.outputModalities,
          ...(profile.pipelineTag ? { pipelineTag: profile.pipelineTag } : {}),
          supportsTools: profile.supportsTools,
          supportsStreaming: profile.supportsStreaming,
        });
        created += 1;
        continue;
      }

      const [, ...duplicateModels] = existingModels;

      if (duplicateModels.length > 0) {
        deduplicated += await txRepo.deleteByIds(duplicateModels.map((model) => model.id));
      }
    }

    return { created, deduplicated };
  }

  private async removeStaleModels(txRepo: ModelTransactionalRepository, existingModels: ModelEntity[], desiredModelNameSet: Set<string>): Promise<number> {
    const staleModelIds = existingModels.filter((model) => !desiredModelNameSet.has(model.name)).map((model) => model.id);
    if (staleModelIds.length === 0) return 0;

    return txRepo.deleteByIds(staleModelIds);
  }
}
