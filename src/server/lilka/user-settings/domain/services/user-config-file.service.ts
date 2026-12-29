import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Injectable } from '@nestjs/common';
import {
  envReferences,
  type ModelTier,
  parseEnvFile,
  parseUserAgentsConfig,
  removeEnvKeys,
  serializeUserAgentsConfig,
  type UserAgentsConfig,
  UserAgentsConfigSchema,
  type UserProviderConfig,
  upsertEnvFile,
} from '@/server/shared/dotagents/dotagents-user-config.schema';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import { type VaultProvidersUserConfig, VaultProvidersUserConfigSchema } from '@/shared/vault-providers/vault-provider-config.schema';

export interface EnvDrift {
  missingInEnv: string[];
  missingInExample: string[];
  extraInEnv: string[];
}

/**
 * User-level DotAgents configuration in `~/.agents/config.yaml`, with secrets
 * referenced as `${VAR}` and stored in `~/.agents/.env`.
 */
@Injectable()
export class UserConfigFileService {
  root(): string {
    return resolveDotAgentsUserRoot();
  }

  configPath(): string {
    return join(this.root(), 'config.yaml');
  }

  envPath(): string {
    return join(this.root(), '.env');
  }

  envExamplePath(): string {
    return join(this.root(), '.env.example');
  }

  async read(): Promise<UserAgentsConfig> {
    const source = await readFile(this.configPath(), 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    return parseUserAgentsConfig(source);
  }

  async write(config: UserAgentsConfig): Promise<void> {
    await this.writeFile(this.configPath(), serializeUserAgentsConfig(UserAgentsConfigSchema.parse(config)), 0o644);
  }

  async upsertProvider(provider: UserProviderConfig): Promise<UserAgentsConfig> {
    const config = await this.read();
    const providers = config.providers.filter((entry) => entry.id !== provider.id);
    providers.push(provider);
    const next = UserAgentsConfigSchema.parse({ ...config, providers });
    await this.write(next);
    return next;
  }

  async removeProvider(id: string): Promise<UserAgentsConfig> {
    const config = await this.read();
    const next = UserAgentsConfigSchema.parse({ ...config, providers: config.providers.filter((entry) => entry.id !== id) });
    await this.write(next);
    return next;
  }

  async setTier(tier: ModelTier, value: string | null): Promise<UserAgentsConfig> {
    const config = await this.read();
    const tiers = { ...config.tiers };
    if (value) tiers[tier] = value;
    else delete tiers[tier];
    const next = UserAgentsConfigSchema.parse({ ...config, tiers });
    await this.write(next);
    return next;
  }

  async getVaultProvidersConfig(): Promise<VaultProvidersUserConfig> {
    const config = await this.read();
    return VaultProvidersUserConfigSchema.parse(config.vault_providers ?? { providers: [] });
  }

  async saveVaultProvidersConfig(nextVaultProviders: VaultProvidersUserConfig): Promise<VaultProvidersUserConfig> {
    const config = await this.read();
    const parsedVaultProviders = VaultProvidersUserConfigSchema.parse(nextVaultProviders);
    // biome-ignore lint/style/useNamingConvention: DotAgents YAML schema uses snake_case field names.
    const next = UserAgentsConfigSchema.parse({ ...config, vault_providers: parsedVaultProviders });
    await this.write(next);
    return parsedVaultProviders;
  }

  async readEnv(): Promise<Map<string, string>> {
    const source = await readFile(this.envPath(), 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return '';
      throw error;
    });
    return parseEnvFile(source);
  }

  async upsertEnv(entries: Record<string, string>): Promise<void> {
    const source = await readFile(this.envPath(), 'utf8').catch(() => '');
    await this.writeFile(this.envPath(), upsertEnvFile(source, entries), 0o600);
  }

  async removeEnv(keys: string[]): Promise<void> {
    const source = await readFile(this.envPath(), 'utf8').catch(() => '');
    if (!source) return;
    await this.writeFile(this.envPath(), removeEnvKeys(source, keys), 0o600);
  }

  /** Keeps `.env.example` as the contract for every referenced variable. */
  async ensureEnvExample(): Promise<string> {
    const config = await this.read();
    const env = await this.readEnv();
    const referenced = new Set<string>();
    for (const provider of config.providers) for (const reference of envReferences(provider.api_key)) referenced.add(reference);
    for (const key of env.keys()) referenced.add(key);
    const current = await readFile(this.envExamplePath(), 'utf8').catch(() => '');
    const merged = parseEnvFile(current);
    const missing = [...referenced].filter((key) => !merged.has(key));
    if (missing.length === 0 && current) return current;
    const source = referenced.size
      ? `${[...referenced]
          .sort()
          .map((key) => `${key}=`)
          .join('\n')}\n`
      : '';
    await this.writeFile(this.envExamplePath(), source, 0o644);
    return source;
  }

  async envDrift(): Promise<EnvDrift> {
    const example = await readFile(this.envExamplePath(), 'utf8').catch(() => null);
    const env = await readFile(this.envPath(), 'utf8').catch(() => null);
    if (example === null && env === null) return { missingInEnv: [], missingInExample: [], extraInEnv: [] };
    const expected = parseEnvFile(example ?? '');
    const actual = parseEnvFile(env ?? '');
    return {
      missingInEnv: [...expected.keys()].filter((key) => !actual.has(key)),
      missingInExample: [...actual.keys()].filter((key) => !expected.has(key)),
      extraInEnv: [...actual.keys()].filter((key) => !expected.has(key)),
    };
  }

  /** Provider ids whose `${VAR}` references are absent from `.env`. */
  async providersWithMissingSecrets(): Promise<{ providerId: string; missing: string[] }[]> {
    const config = await this.read();
    const env = await this.readEnv();
    const result: { providerId: string; missing: string[] }[] = [];
    for (const provider of config.providers) {
      const missing = envReferences(provider.api_key).filter((reference) => !env.has(reference));
      if (missing.length) result.push({ providerId: provider.id, missing });
    }
    return result;
  }

  private async writeFile(path: string, content: string, mode: number): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    const temporary = `${path}.${process.pid}.tmp`;
    await writeFile(temporary, content, { encoding: 'utf8', mode });
    await chmod(temporary, mode);
    await rename(temporary, path);
  }
}
