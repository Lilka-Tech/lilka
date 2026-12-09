import { Injectable } from '@nestjs/common';
import { UserConfigFileService } from '@/server/lilka/user-settings/domain/services/user-config-file.service';
import { envReferences } from '@/server/shared/dotagents/dotagents-user-config.schema';
import type { ProviderEntity } from '../entities/provider.entity';

/**
 * Mirrors provider mutations from SQLite into the portable user profile:
 * the key goes to `~/.agents/.env` and `config.yaml` keeps only `${VAR}`.
 */
@Injectable()
export class UserConfigProjectorService {
  constructor(private readonly userConfig: UserConfigFileService) {}

  envName(providerName: string): string {
    return `LILKA_${providerName
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')}_API_KEY`;
  }

  async project(provider: Pick<ProviderEntity, 'name' | 'baseUrl' | 'apiKey' | 'credentials'>): Promise<void> {
    const config = await this.userConfig.read();
    const existing = config.providers.find((entry) => entry.id === provider.name);
    const envName = this.envName(provider.name);
    const apiKey = provider.apiKey?.trim() || provider.credentials?.find((credential) => credential.apiKey)?.apiKey?.trim();
    if (apiKey) await this.userConfig.upsertEnv({ [envName]: apiKey });
    await this.userConfig.upsertProvider({
      id: provider.name,
      name: provider.name,
      ...(provider.baseUrl ? { base_url: provider.baseUrl } : {}),
      api_key: `\${${envName}}`,
      models: existing?.models ?? [],
      ...(existing?.default_model ? { default_model: existing.default_model } : {}),
    });
    await this.userConfig.ensureEnvExample();
  }

  async remove(providerName: string): Promise<void> {
    const envName = this.envName(providerName);
    const config = await this.userConfig.read();
    await this.userConfig.removeProvider(providerName);
    const stillReferenced = config.providers.some((entry) => entry.id !== providerName && envReferences(entry.api_key).includes(envName));
    if (!stillReferenced) await this.userConfig.removeEnv([envName]);
    await this.userConfig.ensureEnvExample();
  }
}
