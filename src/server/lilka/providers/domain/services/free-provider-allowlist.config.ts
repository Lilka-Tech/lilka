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
 * OpenCode Zen is covered by the `opencode` ACP (shared quota), not a separate API key step.
 */
export const FREE_TIER_API_PROVIDERS: readonly ProviderName[] = [
  ProviderName.OPENROUTER, // `:free` model variants, single key, no card
  ProviderName.NVIDIA_NIM, // NVIDIA free credits / free hosted NIMs
  ProviderName.GROQ, // free tier, 30 RPM, no card
  ProviderName.SAMBANOVA, // free tier, OpenAI-compatible
  ProviderName.GOOGLE, // Google AI Studio free tier (Gemini)
  ProviderName.MISTRAL, // free experimental tier
  ProviderName.HUGGINGFACE, // free serverless inference tier
] as const;

/**
 * OAuth subscription providers whose connected accounts grant model access at
 * no marginal cost inside their plan. Names match the OAuth connection provider
 * names (see `oauth-providers.config.ts`).
 */
export const FREE_OAUTH_ACCOUNT_PROVIDERS: readonly string[] = ['github-copilot-account', 'openai-account'] as const;

/**
 * ACP registry ids the wizard offers to install and connect. IDs match the
 * official ACP registry (https://cdn.agentclientprotocol.com/registry). All
 * ship a usable free path (subscription-backed or free tier) behind their CLIs.
 */
export const FREE_ACP_REGISTRY_IDS: readonly string[] = [
  'kilo',
  'grok-build',
  'antigravity-acp',
  'mistral-vibe',
  'opencode',
] as const;

/**
 * Login argv per free ACP registry id, for CLIs that expose a NON-interactive
 * browser login subcommand (opens the OS browser and completes on a loopback
 * callback). The wizard spawns `<command> [installArgs...] <loginArgs...>`
 * detached so the agent drives the browser flow itself; Lilka never embeds it.
 *
 * Only agents with a documented, scriptable browser login are listed:
 *  - cursor: `cursor-agent login`
 *  - github-copilot-cli: `copilot login` (browser flow by default on desktop)
 * Most free ACPs authenticate interactively on first run / via an in-session
 * prompt, so the wizard installs them but leaves login to first use rather
 * than firing a command that would silently fail.
 */
export const FREE_ACP_LOGIN_ARGS: Readonly<Record<string, readonly string[]>> = {
  cursor: ['login'],
  'github-copilot-cli': ['login'],
} as const;

/** Login argv for an ACP registry id, or undefined when it has no scriptable login. */
export function getFreeAcpLoginArgs(registryId?: string | null): readonly string[] | undefined {
  return registryId ? FREE_ACP_LOGIN_ARGS[registryId.toLowerCase()] : undefined;
}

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
  { provider: ProviderName.NVIDIA_NIM, displayName: 'NVIDIA NIM', keyCreationUrl: 'https://build.nvidia.com' },
  { provider: ProviderName.GROQ, displayName: 'Groq', keyCreationUrl: 'https://console.groq.com/keys' },
  { provider: ProviderName.SAMBANOVA, displayName: 'SambaNova', keyCreationUrl: 'https://cloud.sambanova.ai/apis' },
  { provider: ProviderName.GOOGLE, displayName: 'Google AI Studio', keyCreationUrl: 'https://aistudio.google.com/apikey' },
  { provider: ProviderName.MISTRAL, displayName: 'Mistral', keyCreationUrl: 'https://console.mistral.ai/api-keys' },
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
  name?: string;
  openRouterId?: string | null;
  provider?: { name?: string | null } | null;
  pricePerMTokensIn?: number | null;
  pricePerMTokensOut?: number | null;
};

/** API providers whose integration only exposes the no-cost tier for Lilka Free. */
const EXCLUSIVE_FREE_TIER_API_PROVIDER_SET = new Set<string>([ProviderName.GROQ, ProviderName.SAMBANOVA].map((name) => name.toLowerCase()));

function hasExplicitPaidPricing(model: FreeModelSignal): boolean {
  const priceIn = model.pricePerMTokensIn;
  const priceOut = model.pricePerMTokensOut;
  return (typeof priceIn === 'number' && priceIn > 0) || (typeof priceOut === 'number' && priceOut > 0);
}

function hasExplicitFreePricing(model: FreeModelSignal): boolean {
  if (hasExplicitPaidPricing(model)) return false;
  const priceIn = model.pricePerMTokensIn;
  const priceOut = model.pricePerMTokensOut;
  const hasPriceSignal = priceIn !== null && priceIn !== undefined ? true : priceOut !== null && priceOut !== undefined;
  if (!hasPriceSignal) return false;
  const inIsFree = priceIn === null || priceIn === undefined || priceIn === 0;
  const outIsFree = priceOut === null || priceOut === undefined || priceOut === 0;
  return inIsFree && outIsFree;
}

function modelIdentifiers(model: FreeModelSignal): string[] {
  return [model.name, model.openRouterId].filter((value): value is string => Boolean(value?.trim())).map((value) => value.toLowerCase());
}

/** Heuristic free markers in model ids (OpenRouter `:free`, route `/free`, tier labels, etc.). */
function identifierLooksFree(identifier: string): boolean {
  if (identifier.endsWith(':free') || identifier === 'openrouter/free') return true;
  if (/\/free(?:$|[/:._-])/.test(identifier)) return true;
  if (/(^|[/:._ -])free(?:[-_ ]?(?:tier|plan|preview|experimental))?(?:$|[/:._ -])/.test(identifier)) return true;
  if (/(^|[/:._ -])(?:free[-_]?only|zero[-_]?cost)(?:$|[/:._ -])/.test(identifier)) return true;
  return false;
}

function modelLooksFreeByIdentifier(model: FreeModelSignal): boolean {
  return modelIdentifiers(model).some(identifierLooksFree);
}

/**
 * Automatic free detection for Lilka Free pool membership. Prefer explicit paid
 * pricing (exclude), then free identifiers, then zero reported pricing.
 */
function isFreeByAutomaticSignals(model: FreeModelSignal): boolean {
  if (modelLooksFreeByIdentifier(model)) return true;
  if (hasExplicitPaidPricing(model)) return false;
  if (hasExplicitFreePricing(model)) return true;
  return false;
}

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

  if (isFreeOAuthAccountProvider(providerName)) return true;

  if (isFreeTierApiProvider(providerName)) {
    if (EXCLUSIVE_FREE_TIER_API_PROVIDER_SET.has(providerName)) return true;
    return isFreeByAutomaticSignals(model);
  }

  return isFreeByAutomaticSignals(model);
}
