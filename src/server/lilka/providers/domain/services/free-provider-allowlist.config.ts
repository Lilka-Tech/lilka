import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { getFreeProviderCatalogRule, isAllowlistedFreeModel } from './free-provider-catalog.config';

/**
 * Curated catalog of permanent no-cost remote HTTP API providers aggregated by
 * the "Lilka Free" custom model. Only remote HTTP providers in this allowlist
 * participate in Lilka Free — local runtimes, OAuth accounts, and ACPs are excluded.
 */

export const FREE_TIER_API_PROVIDERS: readonly ProviderName[] = [
  ProviderName.KILO_GATEWAY, // keyless zero-pricing gateway (200 req/h/IP)
  ProviderName.OVHCLOUD, // keyless anonymous AI endpoints (2 RPM/model)
  ProviderName.OPENCODE_ZEN, // strict $0 OpenCode Zen HTTP models
  ProviderName.OPENROUTER, // `:free` model variants, single key, no card
  ProviderName.FREEAI, // `free: true` catalog
  ProviderName.GROQ, // free tier, no card
  ProviderName.NVIDIA_NIM, // NVIDIA free hosted NIMs (curated allowlist)
  ProviderName.RUNCRATE, // GitHub >=30d permanent free tier
  ProviderName.VAAYA, // GitHub >=90d permanent free tier (`:free` / `vaaya/free`)
  ProviderName.FREEINFERENCE, // permanent free chat API
  ProviderName.MISTRAL, // free experimental tier (curated allowlist)
  ProviderName.KIMCHI, // recurring monthly serverless credits
  ProviderName.POOLSIDE, // developer free tier
  ProviderName.ZAI, // permanent $0 GLM-4.7-Flash / GLM-4.6V-Flash
  ProviderName.GONKA, // permanent free ~1M tokens/month
  ProviderName.CLOUDFLARE, // Workers AI 10K neurons/day free tier
  ProviderName.ZENMUX, // Builder free tier ($0 models)
  ProviderName.ROUTEWAY, // Starter free tier (`:free`)
  ProviderName.ANYROUTER, // permanent 500 RPD (`anyrouter/free` / `:free`)
  ProviderName.ORCAROUTER, // Hacker free tier (`orcarouter/free` / `:free`)
  ProviderName.AGNES, // permanent free flash models
  ProviderName.COHERE, // permanent 1,000 req/mo trial
] as const;

const FREE_TIER_API_PROVIDER_SET = new Set<string>(FREE_TIER_API_PROVIDERS.map((name) => name.toLowerCase()));

/** Metadata used by the "Configurar Lilka Free" wizard for each remote HTTP free tier. */
export type FreeApiProviderInfo = {
  provider: ProviderName;
  displayName: string;
  /** External page where the user creates the free API key (opened by the wizard). */
  keyCreationUrl: string;
  /** True when the provider works without any API key (ready out of the box). */
  keyless?: boolean;
  /** True when the provider also requires an account ID in its base URL (Cloudflare Workers AI). */
  requiresAccountId?: boolean;
};

export const FREE_API_PROVIDER_INFO: readonly FreeApiProviderInfo[] = [
  { provider: ProviderName.KILO_GATEWAY, displayName: 'Kilo Gateway', keyCreationUrl: 'https://kilo.ai', keyless: true },
  { provider: ProviderName.OVHCLOUD, displayName: 'OVHcloud AI', keyCreationUrl: 'https://endpoints.ai.cloud.ovh.net', keyless: true },
  { provider: ProviderName.OPENCODE_ZEN, displayName: 'OpenCode Zen', keyCreationUrl: 'https://opencode.ai/auth' },
  { provider: ProviderName.OPENROUTER, displayName: 'OpenRouter', keyCreationUrl: 'https://openrouter.ai/keys' },
  { provider: ProviderName.FREEAI, displayName: 'FreeAI', keyCreationUrl: 'https://www.freeai.com' },
  { provider: ProviderName.GROQ, displayName: 'Groq', keyCreationUrl: 'https://console.groq.com/keys' },
  { provider: ProviderName.NVIDIA_NIM, displayName: 'NVIDIA NIM', keyCreationUrl: 'https://build.nvidia.com/settings/api-keys' },
  { provider: ProviderName.RUNCRATE, displayName: 'Runcrate', keyCreationUrl: 'https://www.runcrate.ai/inference/free' },
  { provider: ProviderName.VAAYA, displayName: 'Vaaya', keyCreationUrl: 'https://vaaya.ai/free-llm-api' },
  { provider: ProviderName.FREEINFERENCE, displayName: 'FreeInference', keyCreationUrl: 'https://freeinference.org' },
  { provider: ProviderName.MISTRAL, displayName: 'Mistral AI', keyCreationUrl: 'https://console.mistral.ai/api-keys' },
  { provider: ProviderName.KIMCHI, displayName: 'Kimchi API', keyCreationUrl: 'https://kimchi.dev' },
  { provider: ProviderName.POOLSIDE, displayName: 'Poolside API', keyCreationUrl: 'https://poolside.ai' },
  { provider: ProviderName.ZAI, displayName: 'Z.AI (GLM)', keyCreationUrl: 'https://z.ai' },
  { provider: ProviderName.GONKA, displayName: 'Gonka Broker', keyCreationUrl: 'https://app.gonkabroker.com/signup' },
  {
    provider: ProviderName.CLOUDFLARE,
    displayName: 'Cloudflare Workers AI',
    keyCreationUrl: 'https://dash.cloudflare.com/profile/api-tokens',
    requiresAccountId: true,
  },
  { provider: ProviderName.ZENMUX, displayName: 'ZenMux', keyCreationUrl: 'https://zenmux.ai' },
  { provider: ProviderName.ROUTEWAY, displayName: 'Routeway', keyCreationUrl: 'https://routeway.ai' },
  { provider: ProviderName.ANYROUTER, displayName: 'AnyRouter', keyCreationUrl: 'https://anyrouter.dev' },
  { provider: ProviderName.ORCAROUTER, displayName: 'OrcaRouter', keyCreationUrl: 'https://orcarouter.ai' },
  { provider: ProviderName.AGNES, displayName: 'Agnes AI', keyCreationUrl: 'https://platform.agnes-ai.com/settings/apiKeys' },
  { provider: ProviderName.COHERE, displayName: 'Cohere', keyCreationUrl: 'https://dashboard.cohere.com/api-keys' },
] as const;

/** True when the provider name belongs to one of the 22 curated remote HTTP free tiers. */
export function isFreeTierApiProvider(providerName?: string | null): boolean {
  return providerName ? FREE_TIER_API_PROVIDER_SET.has(providerName.toLowerCase()) : false;
}

type FreeModelSignal = {
  name?: string;
  openRouterId?: string | null;
  provider?: { name?: string | null } | null;
  pricePerMTokensIn?: number | null;
  pricePerMTokensOut?: number | null;
};

/** Remote HTTP providers whose integration only exposes the no-cost tier for Lilka Free. */
const EXCLUSIVE_FREE_TIER_API_PROVIDER_SET = new Set<string>(
  [ProviderName.GROQ, ProviderName.FREEINFERENCE, ProviderName.KIMCHI, ProviderName.POOLSIDE, ProviderName.GONKA].map((name) => name.toLowerCase()),
);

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
  if (hasExplicitPaidPricing(model)) return false;
  if (modelLooksFreeByIdentifier(model)) return true;
  if (hasExplicitFreePricing(model)) return true;
  return false;
}

/**
 * Determines whether a model is eligible for Lilka Free: it MUST belong to one
 * of the 22 curated remote HTTP free providers and satisfy that provider's
 * free-tier rule (exclusive free provider, curated allowlist, or $0/free signal).
 */
export function isFreeModel(model: FreeModelSignal): boolean {
  const providerName = model.provider?.name?.toLowerCase();
  if (!providerName || !isFreeTierApiProvider(providerName)) return false;

  if (EXCLUSIVE_FREE_TIER_API_PROVIDER_SET.has(providerName)) return true;
  const rule = getFreeProviderCatalogRule(providerName);
  if (rule?.freeFilter === 'allowlist' && !hasExplicitPaidPricing(model) && isAllowlistedFreeModel(providerName, model.name)) {
    return true;
  }
  return isFreeByAutomaticSignals(model);
}
