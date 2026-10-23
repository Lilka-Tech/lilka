import { z } from 'zod';

export const WebFetchInputSchema = z.object({
  url: z.string().trim().url('A valid http(s) URL is required'),
  maxChars: z.number().int().min(500).max(100_000).optional(),
});

export type WebFetchInput = z.infer<typeof WebFetchInputSchema>;

export type WebFetchFailureCode = 'invalid_url' | 'fetch_blocked' | 'fetch_error' | 'rate_limited' | 'web_fetch_disabled';

export type WebFetchFailure = {
  error: string;
  code: WebFetchFailureCode;
  hint?: string;
};

export type WebFetchExtractedContent = {
  url: string;
  title: string;
  content: string;
  truncated: boolean;
};
