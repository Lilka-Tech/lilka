import { Injectable } from '@nestjs/common';
import { HttpMethod } from '@/server/shared/enums/system/http-method.enum';
import { assertPublicHostname, isAllowedPublicResultUrl } from '@/server/shared/security/public-egress.helper';
import { HttpFetchContract } from '../../domain/contracts/http-fetch.contract';
import { WebSearchProviderContract } from '../../domain/contracts/web-search-provider.contract';
import { WebSearchConfigService } from '../../domain/services/web-search-config.service';
import type { WebSearchInput, WebSearchResponse, WebSearchResultItem } from '../../domain/types/web-search.types';

const DDG_HTML_HOST = 'html.duckduckgo.com';
const DDG_HTML_URL = `https://${DDG_HTML_HOST}/html/`;

@Injectable()
export class DuckDuckGoHtmlWebSearchAdapter extends WebSearchProviderContract {
  readonly id = 'duckduckgo_html' as const;

  constructor(
    private readonly httpFetch: HttpFetchContract,
    private readonly configService: WebSearchConfigService,
  ) {
    super();
  }

  async search(input: WebSearchInput, options: { maxResults: number; userAgent: string }, signal?: AbortSignal): Promise<WebSearchResponse> {
    await assertPublicHostname(DDG_HTML_HOST);

    const body = new URLSearchParams({ q: input.query }).toString();
    const timeoutMs = this.configService.resolve().timeoutMs;
    const [response, error] = await this.httpFetch.fetch(
      {
        url: DDG_HTML_URL,
        method: HttpMethod.POST,
        headers: {
          Accept: 'text/html',
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': options.userAgent,
        },
        body,
        timeoutMs,
      },
      signal,
    );

    if (error !== null || response === null) {
      throw Object.assign(new Error(`DuckDuckGo HTML search failed: ${error?.message ?? 'unknown error'}`), { code: 'provider_error' as const });
    }
    if (response.status < 200 || response.status >= 300) {
      throw Object.assign(new Error(`DuckDuckGo HTML returned HTTP ${response.status}`), { code: 'provider_error' as const });
    }

    const results = parseDuckDuckGoHtml(response.body, options.maxResults);
    if (results.length === 0 && !response.body.includes('result__a')) {
      throw Object.assign(new Error('DuckDuckGo HTML markup could not be parsed. Configure LILKA_SEARXNG_BASE_URL for reliable search.'), {
        code: 'provider_error' as const,
      });
    }

    return { provider: 'duckduckgo_html', query: input.query, results };
  }
}

/** Parses DuckDuckGo HTML result blocks (fixture-tested; markup may change). */
export function parseDuckDuckGoHtml(html: string, maxResults: number): WebSearchResultItem[] {
  const items: WebSearchResultItem[] = [];
  const seen = new Set<string>();
  const linkPattern = /class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let linkMatch: RegExpExecArray | null = linkPattern.exec(html);
  while (linkMatch && items.length < maxResults) {
    const url = decodeHtmlEntities(stripTags(linkMatch[1].trim()));
    const title = decodeHtmlEntities(stripTags(linkMatch[2]));
    const tail = html.slice(linkMatch.index, linkMatch.index + 2_500);
    const snippetMatch = tail.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/i) ?? tail.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/div>/i);
    const snippet = decodeHtmlEntities(stripTags(snippetMatch?.[1] ?? ''))
      .replace(/\s+/g, ' ')
      .trim();
    if (title && url && isAllowedPublicResultUrl(url) && !seen.has(url)) {
      seen.add(url);
      items.push({
        rank: items.length + 1,
        title,
        url,
        snippet: snippet.length > 320 ? `${snippet.slice(0, 317)}…` : snippet,
      });
    }
    linkMatch = linkPattern.exec(html);
  }
  return items;
}

function stripTags(value: string): string {
  return value.replace(/<[^>]+>/g, '').trim();
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}
