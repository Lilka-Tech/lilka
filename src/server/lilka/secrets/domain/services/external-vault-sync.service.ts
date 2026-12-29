// nestjs-doctor-ignore-file performance/no-unused-providers
import { randomBytes } from 'node:crypto';
import { access, chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { BadRequestException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { UserConfigFileService } from '@/server/lilka/user-settings/domain/services/user-config-file.service';
import { parseEnvFile } from '@/server/shared/dotagents';
import {
  type DotAgentsSecretsManifest,
  parseDotAgentsSecretsManifest,
  serializeDotAgentsSecretsManifest,
} from '@/server/shared/dotagents/dotagents-secrets-manifest.schema';
import { type CliProcessRunner } from '@/shared/vault-providers/adapters/onepassword-cli.adapter';
import { VaultProviderRegistry } from '@/shared/vault-providers/vault-provider.registry';
import type { VaultFieldSummary, VaultItemSummary, VaultProviderHealth, VaultSummary } from '@/shared/vault-providers/vault-provider.types';
import type { VaultProviderConfig, VaultProvidersUserConfig } from '@/shared/vault-providers/vault-provider-config.schema';
import { validateVaultReference } from '@/shared/vault-providers/vault-reference';
import { LocalSecretVaultService } from './local-secret-vault.service';

export type ProjectSecretSyncStatusKind = 'synced' | 'missing_local' | 'unmapped_local' | 'missing_mapping';

export interface ProjectSecretSyncEntry {
  key: string;
  ref?: string;
  provider?: string;
  required: boolean;
  description?: string;
  hasLocalValue: boolean;
  status: ProjectSecretSyncStatusKind;
}

export interface ProjectSecretSyncStatus {
  manifestPath: string;
  manifestExists: boolean;
  defaultProvider?: string;
  defaultVault?: string;
  entries: ProjectSecretSyncEntry[];
  counts: {
    total: number;
    synced: number;
    missingLocal: number;
    unmappedLocal: number;
    missingMapping: number;
  };
}

export interface VaultProviderStatusSnapshot {
  config: VaultProvidersUserConfig;
  providers: VaultProviderHealth[];
}

export interface BindProjectSecretInput {
  key: string;
  ref: string;
  provider?: string;
  required?: boolean;
  description?: string;
}

export interface PushProjectSecretInput {
  key: string;
  providerId?: string;
  vaultId: string;
  itemId?: string;
  itemTitle?: string;
  fieldLabel?: string;
}

const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

function classifySyncEntryStatus(hasMapping: boolean, hasLocalValue: boolean): ProjectSecretSyncStatusKind {
  if (hasMapping && hasLocalValue) return 'synced';
  if (hasMapping) return 'missing_local';
  return hasLocalValue ? 'unmapped_local' : 'missing_mapping';
}

function buildProjectSyncEntry(
  key: string,
  mapping: DotAgentsSecretsManifest['entries'][string] | undefined,
  manifestProvider: string | undefined,
  hasLocalValue: boolean,
): ProjectSecretSyncEntry {
  if (!mapping) {
    return {
      key,
      ...(manifestProvider ? { provider: manifestProvider } : {}),
      required: false,
      hasLocalValue,
      status: classifySyncEntryStatus(false, hasLocalValue),
    };
  }
  const provider = mapping.provider ?? manifestProvider;
  return {
    key,
    ref: mapping.ref,
    ...(provider ? { provider } : {}),
    required: mapping.required ?? false,
    ...(mapping.description ? { description: mapping.description } : {}),
    hasLocalValue,
    status: classifySyncEntryStatus(true, hasLocalValue),
  };
}

function countSyncStatuses(entries: ProjectSecretSyncEntry[]): ProjectSecretSyncStatus['counts'] {
  const counts = { total: entries.length, synced: 0, missingLocal: 0, unmappedLocal: 0, missingMapping: 0 };
  for (const entry of entries) {
    if (entry.status === 'synced') counts.synced += 1;
    else if (entry.status === 'missing_local') counts.missingLocal += 1;
    else if (entry.status === 'unmapped_local') counts.unmappedLocal += 1;
    else counts.missingMapping += 1;
  }
  return counts;
}

function recordManifestEntry(
  groupedByProvider: Map<string, Record<string, string>>,
  skippedKeys: string[],
  defaultProvider: string | undefined,
  key: string,
  entry: DotAgentsSecretsManifest['entries'][string],
): void {
  if (!validateVaultReference(entry.ref).valid) {
    skippedKeys.push(key);
    return;
  }
  const providerKey = entry.provider ?? defaultProvider ?? '';
  const group = groupedByProvider.get(providerKey) ?? {};
  group[key] = entry.ref;
  groupedByProvider.set(providerKey, group);
}

function appendMissingRequestedKeys(manifest: DotAgentsSecretsManifest, requestedSet: Set<string> | null, skippedKeys: string[]): void {
  if (!requestedSet) return;
  for (const requestedKey of requestedSet) {
    if (!(requestedKey in manifest.entries)) skippedKeys.push(requestedKey);
  }
}

function groupManifestRefsByProvider(
  manifest: DotAgentsSecretsManifest,
  requestedSet: Set<string> | null,
): { groupedByProvider: Map<string, Record<string, string>>; skippedKeys: string[] } {
  const groupedByProvider = new Map<string, Record<string, string>>();
  const skippedKeys: string[] = [];
  for (const [key, entry] of Object.entries(manifest.entries)) {
    if (requestedSet && !requestedSet.has(key)) continue;
    recordManifestEntry(groupedByProvider, skippedKeys, manifest.provider, key, entry);
  }
  appendMissingRequestedKeys(manifest, requestedSet, skippedKeys);
  return { groupedByProvider, skippedKeys };
}

function collectNonEmptyValues(resolvedAll: Record<string, string>, skippedKeys: string[]): Record<string, string> {
  const nonEmpty: Record<string, string> = {};
  for (const [key, value] of Object.entries(resolvedAll)) {
    if (value.length > 0) nonEmpty[key] = value;
    else skippedKeys.push(key);
  }
  return nonEmpty;
}

const EXTERNAL_VAULT_CLI_RUNNER = Symbol('EXTERNAL_VAULT_CLI_RUNNER');

@Injectable()
export class ExternalVaultSyncService {
  private readonly runnerOverride?: CliProcessRunner;

  constructor(
    private readonly localVault: LocalSecretVaultService,
    private readonly userConfig: UserConfigFileService,
    @Optional() @Inject(EXTERNAL_VAULT_CLI_RUNNER) runnerOverride?: CliProcessRunner,
  ) {
    this.runnerOverride = runnerOverride;
  }

  private async loadRegistry(): Promise<{ config: VaultProvidersUserConfig; registry: VaultProviderRegistry }> {
    const config = await this.userConfig.getVaultProvidersConfig();
    const registry = new VaultProviderRegistry(config, this.runnerOverride ? { runner: this.runnerOverride } : undefined);
    return { config, registry };
  }

  async resolveManifestPath(principalId: string, projectId: string): Promise<string> {
    const envPaths = await this.localVault.resolveProjectEnvPaths(principalId, projectId);
    return join(dirname(envPaths.envPath), 'secrets.yaml');
  }

  async getProviderStatuses(): Promise<VaultProviderStatusSnapshot> {
    const { config, registry } = await this.loadRegistry();
    const providers = await Promise.all(
      registry.listConfigs().map(async (providerConfig) => {
        const adapter = registry.getAdapter(providerConfig.id);
        if (!adapter) {
          return {
            providerId: providerConfig.id,
            type: providerConfig.type,
            label: providerConfig.label ?? providerConfig.id,
            enabled: providerConfig.enabled,
            status: 'error' as const,
            capabilities: { envSecrets: false, webLoginAutofill: false, pushSecrets: false, passwordGeneration: false },
            message: 'Provider adapter could not be initialized.',
          };
        }
        return adapter.probeHealth();
      }),
    );
    return { config, providers };
  }

  async saveProviderConfig(input: {
    provider: VaultProviderConfig;
    setAsDefaultEnv?: boolean;
    setAsDefaultBrowser?: boolean;
  }): Promise<VaultProviderStatusSnapshot> {
    const current = await this.userConfig.getVaultProvidersConfig();
    const nextProviders = current.providers.filter((entry) => entry.id !== input.provider.id);
    nextProviders.push(input.provider);

    const nextConfig: VaultProvidersUserConfig = {
      ...current,
      providers: nextProviders,
      // biome-ignore lint/style/useNamingConvention: DotAgents YAML schema uses snake_case field names.
      ...(input.setAsDefaultEnv ? { default_env_provider: input.provider.id } : {}),
      // biome-ignore lint/style/useNamingConvention: DotAgents YAML schema uses snake_case field names.
      ...(input.setAsDefaultBrowser ? { default_browser_provider: input.provider.id } : {}),
    };

    await this.userConfig.saveVaultProvidersConfig(nextConfig);
    return this.getProviderStatuses();
  }

  async listVaults(providerId?: string): Promise<VaultSummary[]> {
    const { registry } = await this.loadRegistry();
    const provider = registry.getEnvProvider(providerId) ?? registry.getAdapter(providerId);
    if (!provider) throw new NotFoundException('No vault provider configured.');
    return provider.listVaults();
  }

  async listVaultItems(providerId?: string, vaultId?: string): Promise<VaultItemSummary[]> {
    const { registry } = await this.loadRegistry();
    const provider = registry.getEnvProvider(providerId);
    if (!provider) throw new NotFoundException('No environment secrets vault provider configured.');
    return provider.listItems(vaultId);
  }

  async listItemFields(providerId: string | undefined, itemId: string, vaultId?: string): Promise<VaultFieldSummary[]> {
    const { registry } = await this.loadRegistry();
    const provider = registry.getEnvProvider(providerId);
    if (!provider) throw new NotFoundException('No environment secrets vault provider configured.');
    return provider.getItemFields(itemId, vaultId);
  }

  async getProjectSyncStatus(principalId: string, projectId: string): Promise<ProjectSecretSyncStatus> {
    const envPaths = await this.localVault.resolveProjectEnvPaths(principalId, projectId);
    const manifestPath = join(dirname(envPaths.envPath), 'secrets.yaml');
    const manifestExists = await access(manifestPath)
      .then(() => true)
      .catch(() => false);
    const manifest = await this.readManifest(manifestPath);
    const localEnv = await this.localVault.readUserProjectEnvMap(principalId, projectId);
    const exampleSource = await readFile(envPaths.examplePath, 'utf8').catch(() => '');
    const exampleKeys = [...parseEnvFile(exampleSource).keys()];

    const allKeys = new Set<string>([...Object.keys(manifest.entries), ...localEnv.keys(), ...exampleKeys]);
    const entries = [...allKeys]
      .sort((a, b) => a.localeCompare(b))
      .map((key) => buildProjectSyncEntry(key, manifest.entries[key], manifest.provider, Boolean(localEnv.get(key))));
    return {
      manifestPath,
      manifestExists,
      ...(manifest.provider ? { defaultProvider: manifest.provider } : {}),
      ...(manifest.vault ? { defaultVault: manifest.vault } : {}),
      entries,
      counts: countSyncStatuses(entries),
    };
  }

  async bindProjectSecret(principalId: string, projectId: string, input: BindProjectSecretInput): Promise<ProjectSecretSyncStatus> {
    const key = input.key.trim();
    if (!ENV_KEY_PATTERN.test(key)) {
      throw new BadRequestException(`Invalid environment key "${key}".`);
    }
    const ref = input.ref.trim();
    const validation = validateVaultReference(ref);
    if (!validation.valid) {
      throw new BadRequestException(validation.reason);
    }

    const envPaths = await this.localVault.resolveProjectEnvPaths(principalId, projectId);
    const manifestPath = join(dirname(envPaths.envPath), 'secrets.yaml');
    const manifest = await this.readManifest(manifestPath);
    const nextManifest: DotAgentsSecretsManifest = {
      ...manifest,
      entries: {
        ...manifest.entries,
        [key]: {
          ref,
          ...(input.provider?.trim() ? { provider: input.provider.trim() } : {}),
          ...(input.required !== undefined ? { required: input.required } : {}),
          ...(input.description?.trim() ? { description: input.description.trim() } : {}),
        },
      },
    };

    await this.writeManifest(manifestPath, nextManifest);
    await this.appendEnvExampleKey(envPaths.examplePath, key);
    return this.getProjectSyncStatus(principalId, projectId);
  }

  async unbindProjectSecret(principalId: string, projectId: string, key: string): Promise<ProjectSecretSyncStatus> {
    const cleanKey = key.trim();
    const manifestPath = await this.resolveManifestPath(principalId, projectId);
    const manifest = await this.readManifest(manifestPath);
    if (!(cleanKey in manifest.entries)) {
      return this.getProjectSyncStatus(principalId, projectId);
    }
    const nextEntries = { ...manifest.entries };
    delete nextEntries[cleanKey];
    await this.writeManifest(manifestPath, { ...manifest, entries: nextEntries });
    return this.getProjectSyncStatus(principalId, projectId);
  }

  private async resolveGroupedProviders(groupedByProvider: Map<string, Record<string, string>>): Promise<Record<string, string>> {
    const { registry } = await this.loadRegistry();
    const resolvedAll: Record<string, string> = {};
    for (const [providerKey, refs] of groupedByProvider) {
      const provider = registry.getEnvProvider(providerKey || undefined);
      if (!provider) {
        throw new NotFoundException(providerKey ? `Vault provider "${providerKey}" is not configured.` : 'No vault provider configured.');
      }
      // Single batched resolution call per provider minimizes Touch ID prompts.
      Object.assign(resolvedAll, await provider.resolveReferences(refs));
    }
    return resolvedAll;
  }

  async pullProjectSecrets(principalId: string, projectId: string, keys?: string[]): Promise<{ pulledKeys: string[]; skippedKeys: string[]; envPath: string }> {
    const envPaths = await this.localVault.resolveProjectEnvPaths(principalId, projectId);
    const manifest = await this.readManifest(join(dirname(envPaths.envPath), 'secrets.yaml'));
    const requestedSet = keys?.length ? new Set(keys.map((key) => key.trim())) : null;
    const { groupedByProvider, skippedKeys } = groupManifestRefsByProvider(manifest, requestedSet);
    if (groupedByProvider.size === 0) return { pulledKeys: [], skippedKeys, envPath: envPaths.envPath };
    const nonEmptyEntries = collectNonEmptyValues(await this.resolveGroupedProviders(groupedByProvider), skippedKeys);
    const pulledKeys = Object.keys(nonEmptyEntries).sort((a, b) => a.localeCompare(b));
    if (pulledKeys.length > 0) await this.localVault.upsertUserProjectSecrets(principalId, projectId, nonEmptyEntries);
    return { pulledKeys, skippedKeys, envPath: envPaths.envPath };
  }

  async pushProjectSecret(
    principalId: string,
    projectId: string,
    input: PushProjectSecretInput,
  ): Promise<{ key: string; reference: string; itemId: string; itemTitle: string; vaultId: string; vaultName: string }> {
    const key = input.key.trim();
    if (!ENV_KEY_PATTERN.test(key)) {
      throw new BadRequestException(`Invalid environment key "${key}".`);
    }
    const localValue = await this.localVault.resolveUserProjectByName(principalId, projectId, key);
    if (!localValue) {
      throw new NotFoundException(`Local secret "${key}" was not found in .agents/.env.`);
    }

    const { registry } = await this.loadRegistry();
    const provider = registry.getEnvProvider(input.providerId);
    if (!provider) {
      throw new NotFoundException('No vault provider configured.');
    }

    const saved = await provider.upsertSecret({
      vaultId: input.vaultId,
      itemId: input.itemId,
      itemTitle: input.itemTitle?.trim() || key,
      fieldLabel: input.fieldLabel?.trim() || key,
      value: localValue,
    });

    await this.bindProjectSecret(principalId, projectId, {
      key,
      ref: saved.reference,
      provider: provider.id,
      required: true,
    });

    return {
      key,
      reference: saved.reference,
      itemId: saved.itemId,
      itemTitle: saved.itemTitle,
      vaultId: saved.vaultId,
      vaultName: saved.vaultName,
    };
  }

  private async readManifest(manifestPath: string): Promise<DotAgentsSecretsManifest> {
    const source = await readFile(manifestPath, 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    return parseDotAgentsSecretsManifest(source);
  }

  private async writeManifest(manifestPath: string, manifest: DotAgentsSecretsManifest): Promise<void> {
    await mkdir(dirname(manifestPath), { recursive: true });
    const temporary = `${manifestPath}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
    await writeFile(temporary, serializeDotAgentsSecretsManifest(manifest), { encoding: 'utf8', mode: 0o644 });
    await chmod(temporary, 0o644);
    await rename(temporary, manifestPath);
  }

  private async appendEnvExampleKey(examplePath: string, key: string): Promise<void> {
    if (!ENV_KEY_PATTERN.test(key)) return;
    const current = await readFile(examplePath, 'utf8').catch(() => '');
    const existing = parseEnvFile(current);
    if (existing.has(key)) return;
    const base = current.replace(/\s*$/, '');
    const next = base ? `${base}\n${key}=\n` : `${key}=\n`;
    await mkdir(dirname(examplePath), { recursive: true });
    const temporary = `${examplePath}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
    await writeFile(temporary, next, { encoding: 'utf8', mode: 0o644 });
    await chmod(temporary, 0o644);
    await rename(temporary, examplePath);
  }
}
