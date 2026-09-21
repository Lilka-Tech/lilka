import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager } from 'typeorm';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { ProviderEntity } from '../../domain/entities/provider.entity';

/** Stable display name of the single virtual model exposed by the umbrella provider. */
export const LILKA_FREE_MODEL_NAME = 'Lilka Free';

/**
 * Seeds the umbrella "Lilka Free" provider and its single virtual model. The
 * provider carries no real base URL or credentials — it is a routing facade
 * whose model resolves, per call, to whichever concrete free resource is
 * currently available (see FreeModelPoolService + LilkaFreeModelAdapter).
 *
 * `configurationRequired` is false so the virtual model is always resolvable;
 * the adapter itself reports a friendly error when the pool is empty.
 *
 * All writes go through {@link runSerializedTransaction}. Lilka uses a single
 * SQLite connection shared by every bootstrap migration/seed; issuing raw
 * `save()` writes here would interleave their implicit BEGIN/COMMIT with an
 * in-flight serialized transaction and crash the boot with
 * "cannot commit - no transaction is active". The seed is idempotent.
 */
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
    const existing = await providers.findOne({ where: { name: ProviderName.LILKA_FREE } });
    if (existing) {
      // Keep the facade converged even if an older row was seeded differently.
      if (existing.billingMode !== ProviderBillingMode.FREE || existing.configurationRequired) {
        existing.billingMode = ProviderBillingMode.FREE;
        existing.configurationRequired = false;
        return providers.save(existing);
      }
      return existing;
    }
    return providers.save(
      providers.create({
        name: ProviderName.LILKA_FREE,
        baseUrl: '',
        billingMode: ProviderBillingMode.FREE,
        configurationRequired: false,
      }),
    );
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
