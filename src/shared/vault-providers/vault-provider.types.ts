import type { VaultProviderType } from './vault-provider-config.schema';

export interface VaultProviderCapabilities {
  envSecrets: boolean;
  webLoginAutofill: boolean;
  pushSecrets: boolean;
  passwordGeneration: boolean;
}

export type VaultProviderHealthStatus = 'ready' | 'locked' | 'not_installed' | 'desktop_integration_disabled' | 'error';

export interface VaultProviderAccount {
  id: string;
  url?: string;
  email?: string;
  shorthand?: string;
}

export interface VaultProviderHealth {
  providerId: string;
  type: VaultProviderType;
  label: string;
  enabled: boolean;
  status: VaultProviderHealthStatus;
  capabilities: VaultProviderCapabilities;
  version?: string;
  binaryPath?: string;
  accounts?: VaultProviderAccount[];
  message?: string;
}

export interface VaultSummary {
  id: string;
  name: string;
}

export interface VaultItemSummary {
  id: string;
  title: string;
  category: string;
  vaultId: string;
  vaultName: string;
}

export interface VaultFieldSummary {
  id: string;
  label: string;
  type: string;
  section?: string;
  reference?: string;
}

export interface UpsertEnvSecretInput {
  vaultId: string;
  itemId?: string;
  itemTitle?: string;
  fieldLabel: string;
  value: string;
}

export interface UpsertEnvSecretResult {
  itemId: string;
  itemTitle: string;
  vaultId: string;
  vaultName: string;
  fieldLabel: string;
  reference: string;
}

export interface WebLoginCandidate {
  id: string;
  title: string;
  username: string;
  urls: string[];
  vaultId: string;
  vaultName: string;
  matchScore?: number;
}

export interface WebLoginCredentials {
  itemId: string;
  username: string;
  password: string;
  totp?: string;
}

export interface CreateWebLoginInput {
  title: string;
  url: string;
  username: string;
  password: string;
  vaultId?: string;
}

export interface PasswordRecipe {
  length?: number;
  uppercase?: boolean;
  lowercase?: boolean;
  digits?: boolean;
  symbols?: boolean;
}

export interface VaultProviderAdapter {
  readonly id: string;
  readonly type: VaultProviderType;
  readonly label: string;
  readonly capabilities: VaultProviderCapabilities;
  probeHealth(): Promise<VaultProviderHealth>;
  listVaults(): Promise<VaultSummary[]>;
}

export interface EnvSecretsProviderCapability {
  listItems(vaultId?: string): Promise<VaultItemSummary[]>;
  getItemFields(itemId: string, vaultId?: string): Promise<VaultFieldSummary[]>;
  resolveReferences(refs: Record<string, string>): Promise<Record<string, string>>;
  upsertSecret(input: UpsertEnvSecretInput): Promise<UpsertEnvSecretResult>;
}

export interface WebLoginAutofillProviderCapability {
  listLoginMetadata(vaultId?: string): Promise<WebLoginCandidate[]>;
  getLoginCredentials(itemId: string, vaultId?: string): Promise<WebLoginCredentials>;
  createLogin(input: CreateWebLoginInput): Promise<WebLoginCandidate>;
  generatePassword(recipe?: PasswordRecipe): string;
}

export function supportsEnvSecrets(adapter: VaultProviderAdapter): adapter is VaultProviderAdapter & EnvSecretsProviderCapability {
  return adapter.capabilities.envSecrets && typeof (adapter as Partial<EnvSecretsProviderCapability>).resolveReferences === 'function';
}

export function supportsWebLoginAutofill(adapter: VaultProviderAdapter): adapter is VaultProviderAdapter & WebLoginAutofillProviderCapability {
  return adapter.capabilities.webLoginAutofill && typeof (adapter as Partial<WebLoginAutofillProviderCapability>).listLoginMetadata === 'function';
}
