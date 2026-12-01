import type { WebSearchInput, WebSearchProviderId, WebSearchResponse } from '../types/web-search.types';

export abstract class WebSearchProviderContract {
  abstract readonly id: WebSearchProviderId;

  abstract search(
    input: WebSearchInput,
    options: { maxResults: number; userAgent: string; searxngBaseUrl?: string | null },
    signal?: AbortSignal,
  ): Promise<WebSearchResponse>;
}
