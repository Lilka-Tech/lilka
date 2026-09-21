import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

/**
 * Curated catalog of no-cost resources aggregated by the "Lilka Free" umbrella
 * provider. A resource qualifies as free either because its reported price is
 * zero/null (e.g. OpenRouter `:free` variants) or because it belongs to this
 * curated allowlist — many free tiers do not report per-token pricing, so the
 * price signal alone is insufficient (requirement 5=b).
 *
 * Nothing here is authoritative about availability: a provider only enters the
 * runtime pool once it has usable credentials, a connected account, or an
 * installed agent. This module is purely the "what counts as free" policy.
 */

/**
 * API-key providers that expose a permanent free tier without a credit card.
 * Names match {@link ProviderName} so the pool can join against seeded providers.
 */
export const FREE_TIER_API_PROVIDERS: readonly ProviderName[] = [
  ProviderName.OPENROUTER, // `:free` model variants, single key, no card
  ProviderName.GROQ, // free tier, 30 RPM, no card
  ProviderName.CEREBRAS, // free tier, OpenAI-compatible, no card
  ProviderName.SAMBANOVA, // free tier, OpenAI-compatible
  ProviderName.GOOGLE, // Google AI Studio free tier (Gemini)
  ProviderName.MISTRAL, // free experimental tier
  ProviderName.NVIDIA_NIM, // NVIDIA free credits / free hosted NIMs
  ProviderName.HUGGINGFACE, // free serverless inference tier
] as const;

/**
 * OAuth subscription providers whose connected accounts grant model access at
 * no marginal cost inside their plan. Names match the OAuth connection provider
 * names (see `oauth-providers.config.ts`).
 */
export const FREE_OAUTH_ACCOUNT_PROVIDERS: readonly string[] = ['github-copilot-account', 'openai-account'] as const;

/**
 * ACP registry ids the wizard offers to install and connect. Grok Build, Kilo
 * Code, Gemini CLI, Qwen Code, OpenCode, Copilot, Codex and Kiro all ship a
 * usable free path (subscription-backed or free tier) behind their own CLIs.
 */
export const FREE_ACP_REGISTRY_IDS: readonly string[] = ['kilo-code', 'grok', 'gemini', 'qwen-code', 'opencode', 'copilot', 'codex', 'kiro-cli'] as const;

const FREE_TIER_API_PROVIDER_SET = new Set<string>(FREE_TIER_API_PROVIDERS.map((name) => name.toLowerCase()));
const FREE_OAUTH_ACCOUNT_PROVIDER_SET = new Set<string>(FREE_OAUTH_ACCOUNT_PROVIDERS.map((name) => name.toLowerCase()));

/** Metadata used by the "Configurar Lilka Free" wizard for each free API tier. */
export type FreeApiProviderInfo = {
  provider: ProviderName;
  displayName: string;
  /** External page where the user creates the free API key (opened by the wizard). */
  keyCreationUrl: string;
};

export const FREE_API_PROVIDER_INFO: readonly FreeApiProviderInfo[] = [
  { provider: ProviderName.OPENROUTER, displayName: 'OpenRouter', keyCreationUrl: 'https://openrouter.ai/keys' },
  { provider: ProviderName.GROQ, displayName: 'Groq', keyCreationUrl: 'https://console.groq.com/keys' },
  { provider: ProviderName.CEREBRAS, displayName: 'Cerebras', keyCreationUrl: 'https://cloud.cerebras.ai/platform/apikeys' },
  { provider: ProviderName.SAMBANOVA, displayName: 'SambaNova', keyCreationUrl: 'https://cloud.sambanova.ai/apis' },
  { provider: ProviderName.GOOGLE, displayName: 'Google AI Studio', keyCreationUrl: 'https://aistudio.google.com/apikey' },
  { provider: ProviderName.MISTRAL, displayName: 'Mistral', keyCreationUrl: 'https://console.mistral.ai/api-keys' },
  { provider: ProviderName.NVIDIA_NIM, displayName: 'NVIDIA NIM', keyCreationUrl: 'https://build.nvidia.com' },
  { provider: ProviderName.HUGGINGFACE, displayName: 'Hugging Face', keyCreationUrl: 'https://huggingface.co/settings/tokens' },
] as const;

const FREE_API_PROVIDER_INFO_BY_NAME = new Map<string, FreeApiProviderInfo>(FREE_API_PROVIDER_INFO.map((info) => [info.provider.toLowerCase(), info]));

/** Wizard metadata for a free API-tier provider, if curated. */
export function getFreeApiProviderInfo(providerName?: string | null): FreeApiProviderInfo | undefined {
  return providerName ? FREE_API_PROVIDER_INFO_BY_NAME.get(providerName.toLowerCase()) : undefined;
}

/** True when the provider name belongs to a curated free API tier. */
export function isFreeTierApiProvider(providerName?: string | null): boolean {
  return providerName ? FREE_TIER_API_PROVIDER_SET.has(providerName.toLowerCase()) : false;
}

/** True when the provider name is an OAuth subscription account counted as free. */
export function isFreeOAuthAccountProvider(providerName?: string | null): boolean {
  return providerName ? FREE_OAUTH_ACCOUNT_PROVIDER_SET.has(providerName.toLowerCase()) : false;
}

/** True when a provider name is a curated free resource of any kind (API tier or OAuth account). */
export function isFreeAllowlistedProvider(providerName?: string | null): boolean {
  return isFreeTierApiProvider(providerName) || isFreeOAuthAccountProvider(providerName);
}

type FreeModelSignal = {
  provider?: { name?: string | null } | null;
  pricePerMTokensIn?: number | null;
  pricePerMTokensOut?: number | null;
};

/**
 * Determines whether a model is free (requirement 5=b): either every reported
 * price is zero/null, or its provider is a curated free resource. The umbrella
 * "Lilka Free" provider itself is never considered a pool member — it is the
 * aggregator, and treating it as free would allow recursive self-selection.
 */
export function isFreeModel(model: FreeModelSignal): boolean {
  const providerName = model.provider?.name?.toLowerCase();
  if (!providerName) return false;
  if (providerName === ProviderName.LILKA_FREE) return false;

  if (isFreeAllowlistedProvider(providerName)) return true;

  const priceIn = model.pricePerMTokensIn;
  const priceOut = model.pricePerMTokensOut;
  const inIsFree = priceIn === null || priceIn === undefined || priceIn === 0;
  const outIsFree = priceOut === null || priceOut === undefined || priceOut === 0;
  // Only treat zero-price as free when at least one price signal was reported.
  const hasPriceSignal = priceIn !== null && priceIn !== undefined ? true : priceOut !== null && priceOut !== undefined;
  return hasPriceSignal && inIsFree && outIsFree;
}
