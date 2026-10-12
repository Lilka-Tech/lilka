import type { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { LILKA_FREE_MODEL_NAME } from '@/server/lilka/providers/outbound/seed/lilka-free.seed';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import type { ResolvedExecutionEntry } from '@/server/shared/types/execution-sequence';
import { FREE_ACP_REGISTRY_IDS, isFreeModel } from './free-provider-allowlist.config';
import { ProviderClassifier } from './provider-classifier.service';

/** Virtual umbrella model seeded for Lilka Free routing. */
export function findLilkaFreeFacadeModel(models: readonly ModelEntity[]): ModelEntity | undefined {
  return models.find((model) => model.provider?.name === ProviderName.LILKA_FREE && model.name === LILKA_FREE_MODEL_NAME);
}

/** Builds the ordered free resource pool used at execution time. */
export function buildFreeResourcePool(models: readonly ModelEntity[], acps: readonly AcpProviderEntity[]): ResolvedExecutionEntry[] {
  return [
    ...models
      .filter((model) => model.interactionKind !== 'choice' && isFreeModel(model))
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
