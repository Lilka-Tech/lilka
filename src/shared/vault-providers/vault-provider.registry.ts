import { type CliProcessRunner, OnePasswordCliAdapter } from './adapters/onepassword-cli.adapter';
import {
  type EnvSecretsProviderCapability,
  supportsEnvSecrets,
  supportsWebLoginAutofill,
  type VaultProviderAdapter,
  type WebLoginAutofillProviderCapability,
} from './vault-provider.types';
import type { VaultProviderConfig, VaultProvidersUserConfig } from './vault-provider-config.schema';

const DEFAULT_ONEPASSWORD_PROVIDER_CONFIG: VaultProviderConfig = {
  id: '1password',
  type: '1password_cli',
  enabled: false,
  label: '1Password',
};

function normalizeVaultProvidersUserConfig(raw?: VaultProvidersUserConfig | null): VaultProvidersUserConfig {
  return {
    // biome-ignore lint/style/useNamingConvention: DotAgents YAML schema uses snake_case field names.
    ...(raw?.default_env_provider ? { default_env_provider: raw.default_env_provider } : {}),
    // biome-ignore lint/style/useNamingConvention: DotAgents YAML schema uses snake_case field names.
    ...(raw?.default_browser_provider ? { default_browser_provider: raw.default_browser_provider } : {}),
    providers: raw?.providers ? [...raw.providers] : [],
  };
}

function listProviderConfigsWithPresets(raw?: VaultProvidersUserConfig | null): VaultProviderConfig[] {
  const normalized = normalizeVaultProvidersUserConfig(raw);
  const hasOnePassword = normalized.providers.some((provider) => provider.type === '1password_cli');
  if (hasOnePassword) return normalized.providers;
  return [DEFAULT_ONEPASSWORD_PROVIDER_CONFIG, ...normalized.providers];
}

function createVaultProviderAdapter(
  config: VaultProviderConfig,
  options?: { runner?: CliProcessRunner; resolveBinary?: () => string | null },
): VaultProviderAdapter {
  switch (config.type) {
    case '1password_cli':
      return new OnePasswordCliAdapter(config, options);
  }
}

export class VaultProviderRegistry {
  private readonly configs: VaultProviderConfig[];
  private readonly defaultEnvProviderId?: string;
  private readonly defaultBrowserProviderId?: string;
  private readonly runner?: CliProcessRunner;

  constructor(config?: VaultProvidersUserConfig | null, options?: { runner?: CliProcessRunner }) {
    const normalized = normalizeVaultProvidersUserConfig(config);
    this.configs = listProviderConfigsWithPresets(normalized);
    this.defaultEnvProviderId = normalized.default_env_provider;
    this.defaultBrowserProviderId = normalized.default_browser_provider;
    this.runner = options?.runner;
  }

  listConfigs(): VaultProviderConfig[] {
    return [...this.configs];
  }

  getAdapter(providerId?: string): VaultProviderAdapter | null {
    const targetId = providerId?.trim();
    const config = targetId ? this.configs.find((entry) => entry.id === targetId) : (this.configs.find((entry) => entry.enabled) ?? this.configs[0] ?? null);
    if (!config) return null;
    return createVaultProviderAdapter(config, this.runner ? { runner: this.runner } : undefined);
  }

  getEnvProvider(providerId?: string): (VaultProviderAdapter & EnvSecretsProviderCapability) | null {
    const selectedId = providerId?.trim() || this.defaultEnvProviderId;
    const adapter = this.getAdapter(selectedId);
    if (adapter && supportsEnvSecrets(adapter)) return adapter;
    const fallback = this.configs.find((entry) => entry.enabled);
    if (!fallback) return null;
    const fallbackAdapter = createVaultProviderAdapter(fallback, this.runner ? { runner: this.runner } : undefined);
    return supportsEnvSecrets(fallbackAdapter) ? fallbackAdapter : null;
  }

  getBrowserAutofillProvider(providerId?: string): (VaultProviderAdapter & WebLoginAutofillProviderCapability) | null {
    const selectedId = providerId?.trim() || this.defaultBrowserProviderId;
    const adapter = selectedId ? this.getAdapter(selectedId) : null;
    if (adapter && supportsWebLoginAutofill(adapter)) return adapter;
    const enabled = this.configs.find((entry) => entry.enabled);
    if (!enabled) return null;
    const enabledAdapter = createVaultProviderAdapter(enabled, this.runner ? { runner: this.runner } : undefined);
    return supportsWebLoginAutofill(enabledAdapter) ? enabledAdapter : null;
  }

  getBrowserProviderConfig(providerId?: string): VaultProviderConfig | null {
    const selectedId = providerId?.trim() || this.defaultBrowserProviderId;
    if (selectedId) {
      return this.configs.find((entry) => entry.id === selectedId) ?? null;
    }
    return this.configs.find((entry) => entry.enabled) ?? null;
  }
}
