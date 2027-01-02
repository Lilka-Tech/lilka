export type OpenRouterPricingTierOverride = {
  minPromptTokens: number;
  prompt: number | null;
  completion: number | null;
  cacheRead: number | null;
  cacheWrite: number | null;
  cacheWrite1h: number | null;
  reasoning: number | null;
};

export type OpenRouterCatalogModel = {
  modelId: string;
  name: string;
  contextLength: number | null;
  promptPrice: number;
  completionPrice: number;
  cacheReadPrice: number | null;
  cacheWritePrice: number | null;
  cacheWrite1hPrice: number | null;
  reasoningPrice: number | null;
  overrides: OpenRouterPricingTierOverride[] | null;
  isFree: boolean;
};

export type OpenRouterCatalogFetchResult = { ok: true; models: OpenRouterCatalogModel[]; fetchedAtMs: number } | { ok: false; error: string };

export abstract class UsagePricingCatalogPort {
  abstract fetchCatalog(options?: { url?: string; timeoutMs?: number }): Promise<OpenRouterCatalogFetchResult>;
}
