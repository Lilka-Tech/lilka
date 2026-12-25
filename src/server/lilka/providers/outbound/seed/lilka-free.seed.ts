import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In } from 'typeorm';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { LILKA_FREE_MODEL_NAME } from '@/server/shared/helpers/lilka-free-model';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { ProviderEntity } from '../../domain/entities/provider.entity';

/** Stable display name of the single virtual model exposed by the umbrella provider. */
export { LILKA_FREE_MODEL_NAME };

/** Seeds the built-in custom model without changing model IDs, and deduplicates legacy copies. */
@Injectable()
export class LilkaFreeSeed implements OnApplicationBootstrap {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.seed();
  }

  async seed(): Promise<{ provider: ProviderEntity; model: ModelEntity }> {
    return runSerializedTransaction(this.dataSource, async (manager) => {
      const provider = await this.ensureProvider(manager);
      const model = await this.ensureModel(manager, provider);
      return { provider, model };
    });
  }

  private async ensureProvider(manager: EntityManager): Promise<ProviderEntity> {
    const providers = manager.getRepository(ProviderEntity);
    const existing = await providers.find({
      where: { name: In(['custom-models', 'lilka-free']) },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    if (existing.length === 0) {
      return providers.save(
        providers.create({
          name: 'custom-models',
          baseUrl: '',
          billingMode: ProviderBillingMode.UNKNOWN,
          configurationRequired: false,
        }),
      );
    }

    const models = manager.getRepository(ModelEntity);
    const providerIds = existing.map((item) => item.id);
    const allCustomModels = await models.find({
      where: { provider: { id: In(providerIds) } },
      relations: { provider: true },
      order: { createdAt: 'ASC', id: 'ASC' },
    });

    const freeModels = allCustomModels.filter((model) => model.name.toLowerCase() === LILKA_FREE_MODEL_NAME.toLowerCase());
    const primaryFree = await this.pickCanonicalFreeModel(manager, freeModels);
    const canonicalProvider =
      (primaryFree ? existing.find((item) => item.id === primaryFree.provider?.id) : undefined) ??
      existing.find((item) => item.name === 'custom-models') ??
      existing[0];
    if (!canonicalProvider) throw new Error('Expected at least one custom-models provider');

    if (canonicalProvider.name !== 'custom-models') {
      canonicalProvider.name = 'custom-models';
      await providers.save(canonicalProvider);
    }

    // Consolidate duplicate Lilka Free rows before removing duplicate custom-models providers.
    if (primaryFree && freeModels.length > 1) {
      for (const duplicate of freeModels) {
        if (duplicate.id === primaryFree.id) continue;
        await this.repointModelReferences(manager, duplicate.id, primaryFree.id);
        await models.delete({ id: duplicate.id });
      }
    }

    // Reassign any remaining non-Lilka-Free custom models to the canonical provider, then remove duplicate providers.
    const duplicateProviderIds = existing.filter((item) => item.id !== canonicalProvider.id).map((item) => item.id);
    if (duplicateProviderIds.length > 0) {
      await manager.query(`UPDATE model_entity SET providerId = ? WHERE providerId IN (${duplicateProviderIds.map(() => '?').join(', ')})`, [
        canonicalProvider.id,
        ...duplicateProviderIds,
      ]);
      await providers.delete({ id: In(duplicateProviderIds) });
    }

    return canonicalProvider;
  }

  private async pickCanonicalFreeModel(manager: EntityManager, candidates: ModelEntity[]): Promise<ModelEntity | null> {
    if (candidates.length === 0) return null;
    if (candidates.length === 1) return candidates[0] ?? null;
    const ranked = await Promise.all(
      candidates.map(async (candidate, index) => {
        const hasSequence = Array.isArray(candidate.executionSequence) && candidate.executionSequence.length > 0 ? 1 : 0;
        const rows = (await manager
          .query('SELECT COUNT(*) as total FROM agent_entity WHERE modelId = ?', [candidate.id])
          .catch(() => [{ total: 0 }])) as Array<{ total?: number }>;
        const refs = Number(rows[0]?.total ?? 0);
        return { candidate, hasSequence, refs, index };
      }),
    );
    ranked.sort((a, b) => b.hasSequence - a.hasSequence || b.refs - a.refs || a.index - b.index);
    return ranked[0]?.candidate ?? null;
  }

  private async repointModelReferences(manager: EntityManager, fromModelId: string, toModelId: string): Promise<void> {
    await manager.query('UPDATE agent_entity SET modelId = ? WHERE modelId = ?', [toModelId, fromModelId]).catch(() => undefined);
    await manager.query('UPDATE model_preference_entity SET modelId = ? WHERE modelId = ?', [toModelId, fromModelId]).catch(() => undefined);
  }

  private async ensureModel(manager: EntityManager, provider: ProviderEntity): Promise<ModelEntity> {
    const models = manager.getRepository(ModelEntity);
    const existing = await models.findOne({ where: { name: LILKA_FREE_MODEL_NAME, provider: { id: provider.id } }, relations: { provider: true } });
    if (existing) return existing;
    return models.save(
      models.create({
        provider,
        name: LILKA_FREE_MODEL_NAME,
        supportsTools: true,
        supportsStreaming: true,
        // No pricing: the umbrella model is always free by construction.
        pricePerMTokensIn: null,
        pricePerMTokensOut: null,
      }),
    );
  }
}
