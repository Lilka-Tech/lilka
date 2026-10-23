import { z } from 'zod';

export const WebSearchTimeRangeSchema = z.enum(['day', 'week', 'month', 'year']);
export type WebSearchTimeRange = z.infer<typeof WebSearchTimeRangeSchema>;

export const WebSearchInputSchema = z.object({
  query: z.string().trim().min(2, 'Query must be at least 2 characters').max(512),
  maxResults: z.number().int().min(1).max(20).optional(),
  locale: z
    .string()
    .trim()
    .max(16)
    .regex(/^[a-zA-Z]{2,3}(-[a-zA-Z]{2,4})?$/, 'Invalid locale')
    .optional(),
  timeRange: WebSearchTimeRangeSchema.optional(),
});

export type WebSearchInput = z.infer<typeof WebSearchInputSchema>;

export type WebSearchProviderId = 'searxng' | 'duckduckgo_html';

export type WebSearchResultItem = {
  rank: number;
  title: string;
  url: string;
  snippet: string;
  sourceEngine?: string;
};

export type WebSearchResponse = {
  provider: WebSearchProviderId;
  query: string;
  results: WebSearchResultItem[];
  truncated?: boolean;
};

export type WebSearchFailureCode =
  | 'web_search_disabled'
  | 'invalid_query'
  | 'rate_limited'
  | 'provider_error'
  | 'provider_misconfigured';

export type WebSearchFailure = {
  error: string;
  code: WebSearchFailureCode;
  hint?: string;
};

export type WebSearchResolvedConfig = {
  enabled: boolean;
  primaryProvider: WebSearchProviderId | 'disabled';
  searxngBaseUrl: string | null;
  maxResultsDefault: number;
  timeoutMs: number;
  rateLimitPerMinute: number;
  userAgent: string;
  redactLogs: boolean;
};
