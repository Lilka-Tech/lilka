import type { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { isLilkaFreeModel } from '@/server/shared/helpers/lilka-free-model';
import type { ResolvedExecutionEntry } from '@/server/shared/types/execution-sequence';
import { modelSupportsTextChat } from '@/shared/models/model-capabilities';
import { FREE_ACP_REGISTRY_IDS, isFreeModel } from './free-provider-allowlist.config';
import { ProviderClassifier } from './provider-classifier.service';

/** Virtual umbrella model seeded for Lilka Free routing. */
export function findLilkaFreeFacadeModel(models: readonly ModelEntity[]): ModelEntity | undefined {
  return models.find(isLilkaFreeModel);
}

/** Builds the ordered free resource pool used at execution time. */
export function buildFreeResourcePool(models: readonly ModelEntity[], acps: readonly AcpProviderEntity[]): ResolvedExecutionEntry[] {
  return [
    ...models
      .filter(
        (model) =>
          modelSupportsTextChat(model) &&
          !model.executionSequence?.length &&
          !['custom-models', 'lilka-free'].includes(model.provider?.name) &&
          isFreeModel(model),
      )
      .filter((model) => Boolean(model.provider?.apiKey?.trim()) || ProviderClassifier.isLocal(model.provider?.name ?? ''))
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((entity) => ({ type: 'model' as const, id: entity.id, entity })),
    ...FREE_ACP_REGISTRY_IDS.flatMap((registryId) =>
      acps
        .filter((provider) => provider.registryId === registryId && provider.lastTestStatus === 'ok')
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((entity) => ({ type: 'acp' as const, id: entity.id, entity })),
    ),
  ];
}
