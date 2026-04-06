import { ProviderName } from '../enums/provider-name.enum';

const LOCAL_PROVIDERS = new Set([ProviderName.OLLAMA, ProviderName.LMSTUDIO]);
const UNAUTHENTICATED_PROVIDERS = new Set([ProviderName.OPENCODE, ProviderName.OPENROUTER, ProviderName.LMSTUDIO]);

export function isLocalProvider(name: string): boolean {
  return LOCAL_PROVIDERS.has(name as ProviderName);
}

export function isUnauthenticatedProvider(name: string): boolean {
  return UNAUTHENTICATED_PROVIDERS.has(name as ProviderName);
}

export function needsApiKey(name: string): boolean {
  return !isLocalProvider(name) && !isUnauthenticatedProvider(name);
}
