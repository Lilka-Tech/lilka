import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

export type FreeModelFilterMode = 'flag-free' | 'zero-cost-zen' | 'zero-pricing' | 'suffix-free' | 'allowlist' | 'all-chat';

export type CuratedFreeModelSpec = {
  id: string;
  contextWindow?: number;
};

export type FreeProviderCatalogRule = {
  provider: ProviderName;
  freeFilter: FreeModelFilterMode;
  /** True when ModelsSeed should sync only free-filtered models (dedicated free provider). */
  filterOnSync: boolean;
  /** Optional catalog endpoint when model listing lives on a different URL than inference. */
  modelsUrl?: string;
  /** When false, omit auth headers/query when fetching `modelsUrl` (e.g. OpenCode Zen returns empty catalog with Bearer auth). */
  modelsAuth?: boolean;
  /** Explicit model ID to use when running auth-differentiation chat probes. */
  probeModel?: string;
  /** True when the provider does not expose a `/models` endpoint (always uses `staticModels`). */
  skipModelsFetch?: boolean;
  /** True when `staticModels` may be used if `/models` is unavailable or returns empty. */
  allowStaticFallback?: boolean;
  /** True when no API key is required to sync or invoke models. */
  keyless?: boolean;
  /** True when `GET /models` is publicly readable without auth, so key validation must probe an auth-gated endpoint. */
  publicModelsCatalog?: boolean;
  /** Optional curated free models + context windows. */
  staticModels?: readonly CuratedFreeModelSpec[];
};

const NON_CHAT_MODEL_PATTERN =
  /\b(embed|embedding|embeddings|rerank|tts|whisper|audio|speech|transcribe|transcription|image|imagen|flux|diffusion|dall-e|moderation|guard|shield|omni-moderation|video|veo|sora|lyria|music)\b/i;

export const FREE_PROVIDER_CATALOG: readonly FreeProviderCatalogRule[] = [
  {
    provider: ProviderName.KILO_GATEWAY,
    freeFilter: 'zero-pricing',
    filterOnSync: true,
    keyless: true,
    publicModelsCatalog: true,
  },
  {
    provider: ProviderName.OVHCLOUD,
    freeFilter: 'allowlist',
    filterOnSync: true,
    keyless: true,
    publicModelsCatalog: true,
    allowStaticFallback: true,
    staticModels: [
      { id: 'DeepSeek-V4.1-Flash-1017', contextWindow: 131072 },
      { id: 'Qwen3.5-397B-A17B', contextWindow: 262144 },
      { id: 'Qwen3.8-27B', contextWindow: 262144 },
      { id: 'gpt-oss-120b', contextWindow: 131072 },
      { id: 'gemma-4-26b-a4b', contextWindow: 262144 },
      { id: 'laguna-xs-2.1', contextWindow: 262144 },
      { id: 'Meta-Llama-3_3-70B-Instruct', contextWindow: 131072 },
    ],
  },
  {
    provider: ProviderName.OPENCODE_ZEN,
    freeFilter: 'zero-cost-zen',
    filterOnSync: true,
    modelsUrl: 'https://opencode.ai/zen/v1/models',
    modelsAuth: false,
    probeModel: 'big-pickle',
    publicModelsCatalog: true,
  },
  {
    provider: ProviderName.OPENROUTER,
    freeFilter: 'zero-pricing',
    filterOnSync: false,
  },
  {
    provider: ProviderName.FREEAI,
    freeFilter: 'flag-free',
    filterOnSync: true,
    publicModelsCatalog: true,
  },
  {
    provider: ProviderName.GROQ,
    freeFilter: 'allowlist',
    filterOnSync: false,
    staticModels: [
      { id: 'openai/gpt-oss-120b', contextWindow: 131072 },
      { id: 'qwen/qwen3.8-27b', contextWindow: 131072 },
      { id: 'openai/gpt-oss-20b', contextWindow: 131072 },
    ],
  },
  {
    provider: ProviderName.NVIDIA_NIM,
    freeFilter: 'allowlist',
    filterOnSync: false,
    publicModelsCatalog: true,
    probeModel: 'nvidia/nemotron-3.5-lightning-30b-a3b',
    staticModels: [
      { id: 'moonshotai/kimi-k3.1-pro', contextWindow: 1048576 },
      { id: 'nvidia/nemotron-3-ultra-550b-a55b', contextWindow: 1048576 },
      { id: 'z-ai/glm-5.3-flash', contextWindow: 1048576 },
      { id: 'nvidia/nemotron-3.5-super-vl-120b-a12b', contextWindow: 1048576 },
      { id: 'nvidia/nemotron-3.5-lightning-30b-a3b', contextWindow: 262144 },
      { id: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning', contextWindow: 262144 },
      { id: 'poolside/laguna-xs-2.1', contextWindow: 262144 },
      { id: 'qwen/qwen4-35b-a3b', contextWindow: 262144 },
      { id: 'minimaxai/minimax-m3.1-flash', contextWindow: 200000 },
      { id: 'stepfun-ai/step-5-preview', contextWindow: 262144 },
    ],
  },
  {
    provider: ProviderName.RUNCRATE,
    freeFilter: 'allowlist',
    filterOnSync: true,
    publicModelsCatalog: true,
    allowStaticFallback: true,
    staticModels: [
      { id: 'deepseek-ai/DeepSeek-V4.1-Flash', contextWindow: 1048576 },
      { id: 'zai-org/GLM-5.3', contextWindow: 1048576 },
      { id: 'zai-org/GLM-5.3-Flash', contextWindow: 1048576 },
      { id: 'Qwen/Qwen3.8-Flash', contextWindow: 1000000 },
      { id: 'openai/gpt-oss-120b', contextWindow: 131072 },
    ],
  },
  {
    provider: ProviderName.VAAYA,
    freeFilter: 'suffix-free',
    filterOnSync: true,
    publicModelsCatalog: true,
    probeModel: 'vaaya/free',
  },
  {
    provider: ProviderName.FREEINFERENCE,
    freeFilter: 'all-chat',
    filterOnSync: true,
    publicModelsCatalog: true,
  },
  {
    provider: ProviderName.MISTRAL,
    freeFilter: 'allowlist',
    filterOnSync: false,
    staticModels: [
      { id: 'codestral-latest', contextWindow: 256000 },
      { id: 'mistral-medium-latest', contextWindow: 256000 },
      { id: 'mistral-small-latest', contextWindow: 256000 },
      { id: 'devstral-small-latest', contextWindow: 128000 },
    ],
  },
  {
    provider: ProviderName.KIMCHI,
    freeFilter: 'all-chat',
    filterOnSync: true,
    publicModelsCatalog: true,
  },
  {
    provider: ProviderName.POOLSIDE,
    freeFilter: 'all-chat',
    filterOnSync: true,
    publicModelsCatalog: true,
  },
  {
    provider: ProviderName.ZAI,
    freeFilter: 'allowlist',
    filterOnSync: true,
    skipModelsFetch: true,
    allowStaticFallback: true,
    publicModelsCatalog: true,
    staticModels: [
      { id: 'glm-4.7-flash', contextWindow: 200000 },
      { id: 'glm-4.6v-flash', contextWindow: 128000 },
    ],
  },
  {
    provider: ProviderName.GONKA,
    freeFilter: 'all-chat',
    filterOnSync: true,
    publicModelsCatalog: true,
  },
  {
    provider: ProviderName.CLOUDFLARE,
    freeFilter: 'allowlist',
    filterOnSync: true,
    skipModelsFetch: true,
    allowStaticFallback: true,
    publicModelsCatalog: true,
    staticModels: [
      { id: '@cf/openai/gpt-oss-120b', contextWindow: 128000 },
      { id: '@cf/google/gemma-4-26b-a4b-it', contextWindow: 256000 },
      { id: '@cf/zai-org/glm-4.7-flash', contextWindow: 131072 },
      { id: '@cf/meta/llama-4-scout-17b-16e-instruct', contextWindow: 131072 },
      { id: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', contextWindow: 24000 },
      { id: '@cf/mistralai/mistral-small-3.1-24b-instruct', contextWindow: 128000 },
    ],
  },
  {
    provider: ProviderName.ZENMUX,
    freeFilter: 'zero-pricing',
    filterOnSync: true,
    publicModelsCatalog: true,
    probeModel: 'z-ai/glm-4.7-flash-free',
  },
  {
    provider: ProviderName.ROUTEWAY,
    freeFilter: 'suffix-free',
    filterOnSync: true,
    publicModelsCatalog: true,
  },
  {
    provider: ProviderName.ANYROUTER,
    freeFilter: 'suffix-free',
    filterOnSync: true,
    publicModelsCatalog: true,
    probeModel: 'anyrouter/free',
  },
  {
    provider: ProviderName.ORCAROUTER,
    freeFilter: 'suffix-free',
    filterOnSync: true,
    publicModelsCatalog: true,
  },
  {
    provider: ProviderName.AGNES,
    freeFilter: 'allowlist',
    filterOnSync: true,
    allowStaticFallback: true,
    publicModelsCatalog: true,
    staticModels: [
      { id: 'agnes-3.0-flash', contextWindow: 256000 },
      { id: 'agnes-2.5-flash', contextWindow: 256000 },
    ],
  },
  {
    provider: ProviderName.COHERE,
    freeFilter: 'allowlist',
    filterOnSync: false,
    allowStaticFallback: true,
    staticModels: [
      { id: 'command-a-03-2025', contextWindow: 256000 },
      { id: 'command-a-reasoning-08-2025', contextWindow: 256000 },
      { id: 'command-r-plus-08-2024', contextWindow: 128000 },
      { id: 'command-r-08-2024', contextWindow: 128000 },
    ],
  },
] as const;

const RULE_BY_PROVIDER = new Map<string, FreeProviderCatalogRule>(FREE_PROVIDER_CATALOG.map((rule) => [rule.provider.toLowerCase(), rule]));

const ALLOWLIST_BY_PROVIDER = new Map<string, Map<string, CuratedFreeModelSpec>>(
  FREE_PROVIDER_CATALOG.filter((rule) => rule.staticModels?.length).map((rule) => [
    rule.provider.toLowerCase(),
    new Map((rule.staticModels ?? []).map((spec) => [spec.id.toLowerCase(), spec])),
  ]),
);

export function getFreeProviderCatalogRule(providerName?: string | null): FreeProviderCatalogRule | undefined {
  return providerName ? RULE_BY_PROVIDER.get(providerName.toLowerCase()) : undefined;
}

export function getCuratedFreeModelSpec(providerName?: string | null, modelName?: string | null): CuratedFreeModelSpec | undefined {
  if (!providerName || !modelName) return undefined;
  return ALLOWLIST_BY_PROVIDER.get(providerName.toLowerCase())?.get(modelName.toLowerCase());
}

export function isAllowlistedFreeModel(providerName?: string | null, modelName?: string | null): boolean {
  return Boolean(getCuratedFreeModelSpec(providerName, modelName));
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function parseNumericPrice(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

const NON_CHAT_TYPES = new Set(['embedding', 'embeddings', 'image', 'audio', 'tts', 'stt', 'video', 'moderation', 'rerank']);

function isNonChatCatalogModel(id: string, raw: Record<string, unknown>): boolean {
  if (NON_CHAT_MODEL_PATTERN.test(id)) return true;
  if (typeof raw.type === 'string' && NON_CHAT_TYPES.has(raw.type.toLowerCase())) return true;
  const outputModalities = asRecord(raw.architecture)?.output_modalities;
  if (typeof outputModalities === 'string') return !outputModalities.toLowerCase().includes('text');
  return Array.isArray(outputModalities) && !outputModalities.includes('text');
}

function hasAnyPricingField(raw: Record<string, unknown>): boolean {
  return Boolean(asRecord(raw.pricing) || asRecord(raw.pricings));
}

function hasZeroPricingsField(raw: Record<string, unknown>): boolean {
  const pricings = asRecord(raw.pricings);
  if (!pricings) return false;
  if (!Array.isArray(pricings.prompt) || !pricings.prompt.length || !Array.isArray(pricings.completion) || !pricings.completion.length) {
    return false;
  }
  const tiers = Object.values(pricings).filter(Array.isArray).flat();
  return tiers.length > 0 && tiers.every((tier) => parseNumericPrice(asRecord(tier)?.value) === 0);
}

const NESTED_PRICE_VALUE_KEYS = ['price_per_million_t', 'price', 'value', 'amount'] as const;

function extractDirectPriceValues(record: Record<string, unknown>): number[] | null | undefined {
  const presentKeys = NESTED_PRICE_VALUE_KEYS.filter((key) => record[key] !== null && record[key] !== undefined && record[key] !== '');
  if (!presentKeys.length) return undefined;
  const values: number[] = [];
  for (const key of presentKeys) {
    const parsed = parseNumericPrice(record[key]);
    if (parsed === null) return null;
    values.push(parsed);
  }
  return values;
}

function extractNestedRecordPrices(record: Record<string, unknown>, depth: number): number[] | null {
  const direct = extractDirectPriceValues(record);
  if (direct !== undefined) return direct;
  const entries = Object.values(record).filter((value) => value !== null && value !== undefined && value !== '');
  if (!entries.length) return null;
  const values: number[] = [];
  for (const entry of entries) {
    const nested = extractPricingNumbers(entry, depth + 1);
    if (nested === null) return null;
    values.push(...nested);
  }
  return values;
}

function extractArrayPrices(items: readonly unknown[], depth: number): number[] | null {
  if (!items.length) return null;
  const values: number[] = [];
  for (const item of items) {
    const nested = extractPricingNumbers(item, depth + 1);
    if (nested === null) return null;
    values.push(...nested);
  }
  return values;
}

function extractPricingNumbers(value: unknown, depth = 0): number[] | null {
  if (depth > 4) return null;
  if (typeof value === 'number' || typeof value === 'string') {
    const parsed = parseNumericPrice(value);
    return parsed === null ? null : [parsed];
  }
  if (Array.isArray(value)) return extractArrayPrices(value, depth);
  const record = asRecord(value);
  return record ? extractNestedRecordPrices(record, depth) : null;
}

function isZeroPricingChannel(value: unknown): boolean {
  const values = extractPricingNumbers(value);
  return values !== null && values.length > 0 && values.every((n) => n === 0);
}

function hasZeroPricingField(raw: Record<string, unknown>): boolean {
  const pricing = asRecord(raw.pricing);
  if (pricing) {
    if (!isZeroPricingChannel(pricing.prompt ?? pricing.input)) return false;
    if (!isZeroPricingChannel(pricing.completion ?? pricing.output)) return false;
    const quoted = Object.values(pricing).filter((value) => value !== null && value !== undefined && value !== '');
    return quoted.length > 0 && quoted.every(isZeroPricingChannel);
  }
  return hasZeroPricingsField(raw);
}

function readCostChannel(textCost: Record<string, unknown> | null, cost: Record<string, unknown> | null, key: 'input' | 'output'): number | null {
  const nested = asRecord(textCost?.[key]);
  return parseNumericPrice(nested?.price ?? cost?.[key]);
}

function supportsOpenCodeZenTools(raw: Record<string, unknown>): boolean {
  const capabilities = asRecord(raw.capabilities);
  if (!capabilities) return true;
  const toolsCap = capabilities.tools;
  if (toolsCap === false) return false;
  const toolsRecord = asRecord(toolsCap);
  return !toolsRecord || toolsRecord.supported !== false;
}

function isOpenCodeZenFreeEntry(raw: Record<string, unknown>): boolean {
  if (!supportsOpenCodeZenTools(raw) || raw.recommended_api === 'systemone') return false;
  const cost = asRecord(raw.cost);
  const textCost = cost ? asRecord(cost.text) : null;
  const inputPrice = readCostChannel(textCost, cost, 'input');
  const outputPrice = readCostChannel(textCost, cost, 'output');
  if (inputPrice !== null && outputPrice !== null) return inputPrice === 0 && outputPrice === 0;
  return hasZeroPricingField(raw);
}

function hasFreeSuffix(id: string): boolean {
  const lower = id.toLowerCase();
  return lower.endsWith(':free') || lower.endsWith('/free') || lower.endsWith('-free') || lower.includes('/free:');
}

export type FilteredCatalogModel = {
  id: string;
  contextWindow?: number;
};

function readContextWindow(raw: Record<string, unknown>, fallback?: number): number | undefined {
  for (const candidate of [raw.context_length, raw.context_window, raw.max_context_length, asRecord(raw.limit)?.context]) {
    if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate > 0) {
      return Math.trunc(candidate);
    }
  }
  return fallback;
}

type FilterMatchResult = { include: boolean; fallbackCtx?: number };
type FilterMatcher = (id: string, raw: Record<string, unknown>, allowlist?: Map<string, CuratedFreeModelSpec>) => FilterMatchResult;

const FREE_FILTER_MATCHERS: Record<FreeModelFilterMode, FilterMatcher> = {
  'flag-free': (id, raw) => ({
    include: (!hasAnyPricingField(raw) || hasZeroPricingField(raw)) && (raw.free === true || hasZeroPricingField(raw) || hasFreeSuffix(id)),
  }),
  'zero-cost-zen': (_id, raw) => ({ include: isOpenCodeZenFreeEntry(raw) }),
  'zero-pricing': (id, raw) => ({ include: hasZeroPricingField(raw) || (hasFreeSuffix(id) && !hasAnyPricingField(raw)) }),
  'suffix-free': (id, raw) => ({ include: hasFreeSuffix(id) && (!hasAnyPricingField(raw) || hasZeroPricingField(raw)) }),
  allowlist: (id, _raw, allowlist) => {
    const spec = allowlist?.get(id.toLowerCase());
    return { include: Boolean(spec), fallbackCtx: spec?.contextWindow };
  },
  'all-chat': () => ({ include: true }),
};

function extractEntryId(raw: Record<string, unknown> | null): string {
  if (!raw) return '';
  if (typeof raw.id === 'string') return raw.id.trim();
  return typeof raw.name === 'string' ? raw.name.trim() : '';
}

/**
 * Extracts and filters models from a raw `/models` payload according to the
 * provider's declarative free-catalog rule. Returns `null` when the provider
 * does not enforce sync-time free filtering.
 */
export function filterFreeCatalogPayload(providerName: string, body: unknown): FilteredCatalogModel[] | null {
  const rule = getFreeProviderCatalogRule(providerName);
  if (!rule?.filterOnSync) return null;

  const list = asRecord(body)?.data ?? asRecord(body)?.models;
  if (!Array.isArray(list)) return [];

  const allowlist = ALLOWLIST_BY_PROVIDER.get(rule.provider.toLowerCase());
  const matcher = FREE_FILTER_MATCHERS[rule.freeFilter];
  const seen = new Set<string>();
  const matched: FilteredCatalogModel[] = [];

  for (const item of list) {
    const raw = asRecord(item);
    const id = extractEntryId(raw);
    if (!id || !raw || seen.has(id) || isNonChatCatalogModel(id, raw)) continue;

    const decision = matcher(id, raw, allowlist);
    if (!decision.include) continue;
    seen.add(id);
    matched.push({ id, contextWindow: readContextWindow(raw, decision.fallbackCtx) });
  }

  return matched;
}
