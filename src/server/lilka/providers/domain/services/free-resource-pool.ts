import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { isLilkaFreeModel } from '@/server/shared/helpers/lilka-free-model';
import type { ResolvedExecutionEntry } from '@/server/shared/types/execution-sequence';
import { modelSupportsTextChat } from '@/shared/models/model-capabilities';
import { isFreeModel, isFreeTierApiProvider } from './free-provider-allowlist.config';
import { ProviderClassifier } from './provider-classifier.service';

/** Virtual umbrella model seeded for Lilka Free routing. */
export function findLilkaFreeFacadeModel(models: readonly ModelEntity[]): ModelEntity | undefined {
  return models.find(isLilkaFreeModel);
}

/** Builds the ordered remote HTTP free resource pool used at execution time. */
export function buildFreeResourcePool(models: readonly ModelEntity[]): ResolvedExecutionEntry[] {
  return models
    .filter(
      (model) =>
        modelSupportsTextChat(model) &&
        !model.executionSequence?.length &&
        !model.routerConfig &&
        isFreeTierApiProvider(model.provider?.name) &&
        isFreeModel(model),
    )
    .filter(
      (model) =>
        !ProviderClassifier.hasUnconfiguredBaseUrlTemplate(model.provider?.baseUrl) &&
        (Boolean(model.provider?.apiKey?.trim()) ||
          Boolean(model.provider?.authFields?.some((field) => field.value?.trim())) ||
          ProviderClassifier.isKeylessFreeApi(model.provider?.name ?? '')),
    )
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((entity) => ({ type: 'model' as const, id: entity.id, entity }));
}
