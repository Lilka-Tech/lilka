import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager } from 'typeorm';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { ProviderEntity } from '../../domain/entities/provider.entity';

/** Stable display name of the single virtual model exposed by the umbrella provider. */
export { LILKA_FREE_MODEL_NAME } from '@/server/shared/helpers/lilka-free-model';

import { LILKA_FREE_MODEL_NAME } from '@/server/shared/helpers/lilka-free-model';

/** Seeds the built-in custom model and migrates the legacy provider without changing model IDs. */
@Injectable()
export class LilkaFreeSeed implements OnApplicationBootstrap {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.seed();
  }

  async seed(): Promise<{ provider: ProviderEntity; model: ModelEntity }> {
    return runSerializedTransaction(this.dataSource, async (manager) => {
      const provider = await this.ensureProvider(manager);
      const models = manager.getRepository(ModelEntity);
      const legacy = await manager.getRepository(ProviderEntity).findOne({ where: { name: ProviderName.LILKA_FREE } });
      if (legacy) {
        // Reassign first to preserve model IDs and all agent references before the cascading delete.
        const legacyModels = await models.find({ where: { provider: { id: legacy.id } } });
        for (const model of legacyModels) await models.save({ ...model, provider });
        await manager.getRepository(ProviderEntity).delete(legacy.id);
      }
      const model = await this.ensureModel(manager, provider);
      return { provider, model };
    });
  }

  private async ensureProvider(manager: EntityManager): Promise<ProviderEntity> {
    const providers = manager.getRepository(ProviderEntity);
    const existing = await providers.findOne({ where: { name: 'custom-models' } });
    if (existing) {
      // Keep the facade converged even if an older row was seeded differently.
      if (existing.billingMode !== ProviderBillingMode.UNKNOWN || existing.configurationRequired) {
        existing.billingMode = ProviderBillingMode.UNKNOWN;
        existing.configurationRequired = false;
        return providers.save(existing);
      }
      return existing;
    }
    return providers.save(
      providers.create({
        name: 'custom-models',
        baseUrl: '',
        billingMode: ProviderBillingMode.UNKNOWN,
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
