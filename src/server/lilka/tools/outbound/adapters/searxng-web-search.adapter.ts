import { Injectable } from '@nestjs/common';
import { HttpMethod } from '@/server/shared/enums/system/http-method.enum';
import { assertPublicHostname, isAllowedPublicResultUrl } from '@/server/shared/security/public-egress.helper';
import { HttpFetchContract } from '../../domain/contracts/http-fetch.contract';
import { WebSearchProviderContract } from '../../domain/contracts/web-search-provider.contract';
import { WebSearchConfigService } from '../../domain/services/web-search-config.service';
import type { WebSearchInput, WebSearchResponse, WebSearchResultItem } from '../../domain/types/web-search.types';

type SearxngJsonResult = {
  results?: Array<{ title?: string; url?: string; content?: string; engine?: string }>;
};

@Injectable()
export class SearxngWebSearchAdapter extends WebSearchProviderContract {
  readonly id = 'searxng' as const;

  constructor(
    private readonly httpFetch: HttpFetchContract,
    private readonly configService: WebSearchConfigService,
  ) {
    super();
  }

  async search(
    input: WebSearchInput,
    options: { maxResults: number; userAgent: string; searxngBaseUrl?: string | null },
    signal?: AbortSignal,
  ): Promise<WebSearchResponse> {
    const baseUrl = options.searxngBaseUrl ?? this.configService.resolve().searxngBaseUrl;
    if (!baseUrl) {
      throw Object.assign(new Error('SearXNG base URL is not configured'), { code: 'provider_misconfigured' as const });
    }

    const host = new URL(baseUrl).hostname;
    await assertPublicHostname(host);

    const url = new URL('/search', `${baseUrl}/`);
    url.searchParams.set('q', input.query);
    url.searchParams.set('format', 'json');
    if (input.locale) url.searchParams.set('language', input.locale);
    if (input.timeRange) url.searchParams.set('time_range', input.timeRange);

    const timeoutMs = this.configService.resolve().timeoutMs;
    const [response, error] = await this.httpFetch.fetch(
      {
        url: url.toString(),
        method: HttpMethod.GET,
        headers: { Accept: 'application/json', 'User-Agent': options.userAgent },
        timeoutMs,
      },
      signal,
    );

    if (error !== null || response === null) {
      throw Object.assign(new Error(`SearXNG request failed: ${error?.message ?? 'unknown error'}`), { code: 'provider_error' as const });
    }
    if (response.status < 200 || response.status >= 300) {
      throw Object.assign(new Error(`SearXNG returned HTTP ${response.status}`), { code: 'provider_error' as const });
    }

    let parsed: SearxngJsonResult;
    try {
      parsed = JSON.parse(response.body) as SearxngJsonResult;
    } catch {
      throw Object.assign(new Error('SearXNG response was not valid JSON'), { code: 'provider_error' as const });
    }

    const results = this.normalizeResults(parsed, options.maxResults);
    return { provider: 'searxng', query: input.query, results };
  }

  private normalizeResults(parsed: SearxngJsonResult, maxResults: number): WebSearchResultItem[] {
    const items: WebSearchResultItem[] = [];
    const seen = new Set<string>();
    for (const row of parsed.results ?? []) {
      const url = row.url?.trim();
      const title = row.title?.trim();
      if (!url || !title || !isAllowedPublicResultUrl(url)) continue;
      if (seen.has(url)) continue;
      seen.add(url);
      items.push({
        rank: items.length + 1,
        title,
        url,
        snippet: this.truncateSnippet(row.content?.trim() ?? ''),
        ...(row.engine ? { sourceEngine: row.engine } : {}),
      });
      if (items.length >= maxResults) break;
    }
    return items;
  }

  private truncateSnippet(text: string): string {
    const normalized = text.replace(/\s+/g, ' ').trim();
    return normalized.length > 320 ? `${normalized.slice(0, 317)}…` : normalized;
  }
}
