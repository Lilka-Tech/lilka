import { ProviderName } from '../enums/provider-name.enum';

const LOCAL_PROVIDERS = new Set([
  ProviderName.OLLAMA,
  ProviderName.LMSTUDIO,
  ProviderName.LLAMACPP,
  ProviderName.VLLM,
]);
const UNAUTHENTICATED_PROVIDERS = new Set([
  ProviderName.LMSTUDIO,
  ProviderName.OPENCODE,
  ProviderName.OPENROUTER,
  ProviderName.OLLAMA,
  ProviderName.LLAMACPP,
  ProviderName.VLLM,
]);

export function isLocalProvider(name: string): boolean {
  return LOCAL_PROVIDERS.has(name as ProviderName);
}

export function isUnauthenticatedProvider(name: string): boolean {
  return UNAUTHENTICATED_PROVIDERS.has(name as ProviderName);
}

export function needsApiKey(name: string): boolean {
  return !isLocalProvider(name) && !isUnauthenticatedProvider(name);
}
