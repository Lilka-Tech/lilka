import { Injectable } from '@nestjs/common';
import {
  type OpenRouterCatalogFetchResult,
  type OpenRouterCatalogModel,
  type OpenRouterPricingTierOverride,
  UsagePricingCatalogPort,
} from '../../domain/contracts/usage-pricing-catalog.port';
import { asRecord, readNonEmptyString, sanitizeErrorDetail } from './external-collectors/collector-file-utils';

export const DEFAULT_OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models';
const DEFAULT_OPENROUTER_TIMEOUT_MS = 15_000;

function isOpenRouterHost(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.hostname === 'openrouter.ai' && (parsed.port === '' || parsed.port === '443');
  } catch {
    return false;
  }
}

function parseNonNegativePrice(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

function parseTierOverrideItem(item: unknown): OpenRouterPricingTierOverride | null {
  const rec = asRecord(item);
  if (!rec) return null;
  const minPromptTokens = Number(rec.min_prompt_tokens);
  if (!Number.isFinite(minPromptTokens)) return null;
  return {
    minPromptTokens,
    prompt: parseNonNegativePrice(rec.prompt),
    completion: parseNonNegativePrice(rec.completion),
    cacheRead: parseNonNegativePrice(rec.input_cache_read),
    cacheWrite: parseNonNegativePrice(rec.input_cache_write),
    cacheWrite1h: parseNonNegativePrice(rec.input_cache_write_1h),
    reasoning: parseNonNegativePrice(rec.internal_reasoning),
  };
}

function parseTierOverrides(rawOverrides: unknown): OpenRouterPricingTierOverride[] | null {
  if (!Array.isArray(rawOverrides) || rawOverrides.length === 0) return null;

  const parsed: OpenRouterPricingTierOverride[] = [];
  for (const item of rawOverrides) {
    const override = parseTierOverrideItem(item);
    if (override) parsed.push(override);
  }

  if (parsed.length === 0) return null;
  parsed.sort((a, b) => a.minPromptTokens - b.minPromptTokens);
  return parsed;
}

function parsePositiveContextLength(value: unknown): number | null {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function isFreeCatalogModel(modelId: string, promptPrice: number, completionPrice: number): boolean {
  return modelId.endsWith(':free') || (promptPrice === 0 && completionPrice === 0);
}

function parseCatalogModelEntry(entry: unknown): OpenRouterCatalogModel | null {
  const rec = asRecord(entry);
  const modelId = readNonEmptyString(rec?.id);
  if (!rec || !modelId) return null;

  const pricing = asRecord(rec.pricing) ?? {};
  const promptPrice = parseNonNegativePrice(pricing.prompt) ?? 0;
  const completionPrice = parseNonNegativePrice(pricing.completion) ?? 0;

  return {
    modelId,
    name: readNonEmptyString(rec.name) ?? modelId,
    contextLength: parsePositiveContextLength(rec.context_length),
    promptPrice,
    completionPrice,
    cacheReadPrice: parseNonNegativePrice(pricing.input_cache_read),
    cacheWritePrice: parseNonNegativePrice(pricing.input_cache_write),
    cacheWrite1hPrice: parseNonNegativePrice(pricing.input_cache_write_1h),
    reasoningPrice: parseNonNegativePrice(pricing.internal_reasoning),
    overrides: parseTierOverrides(pricing.overrides),
    isFree: isFreeCatalogModel(modelId, promptPrice, completionPrice),
  };
}

export function parseOpenRouterCatalogPayload(payload: unknown): OpenRouterCatalogModel[] {
  const root = asRecord(payload);
  const rawList = root?.data;
  if (!Array.isArray(rawList)) return [];

  const models: OpenRouterCatalogModel[] = [];
  for (const entry of rawList) {
    const parsed = parseCatalogModelEntry(entry);
    if (parsed) models.push(parsed);
  }
  return models;
}

export type FetchOpenRouterCatalogOptions = {
  url?: string;
  timeoutMs?: number;
  fetcher?: typeof fetch;
  nowMs?: number;
};

function fetchCatalogResponse(fetcher: typeof fetch, url: string, timeoutMs: number): Promise<Response> {
  return fetcher(url, {
    method: 'GET',
    headers: {
      accept: 'application/json',
      'user-agent': 'lilka-usage/1.0',
    },
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
  });
}

export async function fetchOpenRouterCatalog(options: FetchOpenRouterCatalogOptions = {}): Promise<OpenRouterCatalogFetchResult> {
  const url = options.url ?? DEFAULT_OPENROUTER_MODELS_URL;
  if (!isOpenRouterHost(url)) {
    return { ok: false, error: 'OPENROUTER_HOST_MISMATCH' };
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_OPENROUTER_TIMEOUT_MS;
  const fetcher = options.fetcher ?? fetch;
  const fetchedAtMs = options.nowMs ?? Date.now();

  try {
    const response = await fetchCatalogResponse(fetcher, url, timeoutMs);
    if (!response.ok) return { ok: false, error: `HTTP_${response.status}` };

    const models = parseOpenRouterCatalogPayload(await response.json());
    return models.length > 0 ? { ok: true, models, fetchedAtMs } : { ok: false, error: 'EMPTY_CATALOG' };
  } catch (error) {
    return { ok: false, error: sanitizeErrorDetail(error, 'OPENROUTER_FETCH_FAILED') };
  }
}

@Injectable()
export class OpenRouterPricingCatalogAdapter extends UsagePricingCatalogPort {
  fetchCatalog(options?: FetchOpenRouterCatalogOptions): Promise<OpenRouterCatalogFetchResult> {
    return fetchOpenRouterCatalog(options);
  }
}
