import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { UserConfigFileService } from '@/server/lilka/user-settings/domain/services/user-config-file.service';
import { resolveEnvValue } from '@/server/shared/dotagents/dotagents-user-config.schema';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { ProviderEntity } from '../../domain/entities/provider.entity';

/**
 * Imports `~/.agents/config.yaml` providers and models into the runtime index.
 * Secrets stay in `~/.agents/.env`; SQLite receives only the resolved value
 * needed to call the provider, never a reference to a file path.
 */
@Injectable()
export class UserConfigSeed {
  constructor(
    private readonly userConfig: UserConfigFileService,
    @InjectRepository(ProviderEntity) private readonly providers: Repository<ProviderEntity>,
    @InjectRepository(ModelEntity) private readonly models: Repository<ModelEntity>,
  ) {}

  async runBootstrap(): Promise<void> {
    const config = await this.userConfig.read();
    if (config.providers.length === 0) return;
    const env = await this.userConfig.readEnv();
    for (const entry of config.providers) {
      const apiKey = resolveEnvValue(entry.api_key, env);
      const existing = await this.providers.findOne({ where: { name: entry.id } });
      let provider = existing;
      const baseUrl = entry.base_url ?? existing?.baseUrl ?? '';
      if (provider) {
        await this.providers.update(provider.id, { baseUrl, ...(apiKey !== undefined ? { apiKey } : {}) });
        provider = { ...provider, baseUrl, ...(apiKey !== undefined ? { apiKey } : {}) };
      } else {
        provider = await this.providers.save(
          this.providers.create({
            name: entry.id,
            baseUrl,
            ...(apiKey !== undefined ? { apiKey } : {}),
            configurationRequired: !apiKey,
            billingMode: ProviderBillingMode.UNKNOWN,
          }),
        );
      }
      for (const modelName of entry.models) {
        const model = await this.models.findOne({ where: { name: modelName, provider: { id: provider.id } } });
        if (!model) await this.models.save(this.models.create({ name: modelName, provider }));
      }
    }
  }
}
