import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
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
 * the adapter itself reports a friendly error when the pool is empty. The seed
 * is idempotent and safe to run on every bootstrap.
 */
@Injectable()
export class LilkaFreeSeed implements OnApplicationBootstrap {
  constructor(
    @InjectRepository(ProviderEntity)
    private readonly providers: Repository<ProviderEntity>,
    @InjectRepository(ModelEntity)
    private readonly models: Repository<ModelEntity>,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.seed();
  }

  async seed(): Promise<{ provider: ProviderEntity; model: ModelEntity }> {
    const provider = await this.ensureProvider();
    const model = await this.ensureModel(provider);
    return { provider, model };
  }

  private async ensureProvider(): Promise<ProviderEntity> {
    const existing = await this.providers.findOne({ where: { name: ProviderName.LILKA_FREE } });
    if (existing) {
      // Keep the facade converged even if an older row was seeded differently.
      if (existing.billingMode !== ProviderBillingMode.FREE || existing.configurationRequired) {
        existing.billingMode = ProviderBillingMode.FREE;
        existing.configurationRequired = false;
        return this.providers.save(existing);
      }
      return existing;
    }
    return this.providers.save(
      this.providers.create({
        name: ProviderName.LILKA_FREE,
        baseUrl: '',
        billingMode: ProviderBillingMode.FREE,
        configurationRequired: false,
      }),
    );
  }

  private async ensureModel(provider: ProviderEntity): Promise<ModelEntity> {
    const existing = await this.models.findOne({ where: { name: LILKA_FREE_MODEL_NAME, provider: { id: provider.id } }, relations: { provider: true } });
    if (existing) return existing;
    return this.models.save(
      this.models.create({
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
