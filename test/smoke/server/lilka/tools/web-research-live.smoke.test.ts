import { describe, expect, it } from 'bun:test';
import { WebFetchService } from '@/server/lilka/tools/application/services/web-fetch.service';
import { WebSearchService } from '@/server/lilka/tools/application/services/web-search.service';
import { HtmlContentExtractorService } from '@/server/lilka/tools/domain/services/html-content-extractor.service';
import { HttpValidationService } from '@/server/lilka/tools/domain/services/http-validation.service';
import { WebOutboundRateLimiterService } from '@/server/lilka/tools/domain/services/web-outbound-rate-limiter.service';
import { WebSearchConfigService } from '@/server/lilka/tools/domain/services/web-search-config.service';
import { DuckDuckGoHtmlWebSearchAdapter } from '@/server/lilka/tools/outbound/adapters/duckduckgo-html-web-search.adapter';
import { HttpFetchAdapter } from '@/server/lilka/tools/outbound/adapters/http-fetch.adapter';
import { SearxngWebSearchAdapter } from '@/server/lilka/tools/outbound/adapters/searxng-web-search.adapter';
import { HttpPort } from '@/server/shared/modules/http/http.port';
import { createPinoLoggerMock } from '../../../../utils/logger.mock';

const live = process.env.LILKA_WEB_RESEARCH_LIVE === '1';
const describeLive = live ? describe : describe.skip;

describeLive('web research live smoke', () => {
  it('searches and fetches a public page', async () => {
    const logger = createPinoLoggerMock() as never;
    process.env.LILKA_WEB_SEARCH_PROVIDER = process.env.LILKA_SEARXNG_BASE_URL ? 'auto' : 'duckduckgo_html';
    const httpFetch = new HttpFetchAdapter(logger, new HttpPort(logger));
    const config = new WebSearchConfigService(new HttpValidationService(logger), logger);
    const limiter = new WebOutboundRateLimiterService();
    const search = new WebSearchService(
      config,
      limiter,
      new SearxngWebSearchAdapter(httpFetch, config),
      new DuckDuckGoHtmlWebSearchAdapter(httpFetch, config),
      logger,
    );
    const fetch = new WebFetchService(httpFetch, new HttpValidationService(logger), new HtmlContentExtractorService(), limiter, logger);

    const searchResult = await search.search({ query: 'IANA example domain', maxResults: 3 });
    if (typeof searchResult === 'string') {
      expect(searchResult.length).toBeGreaterThan(20);
    } else {
      expect(['provider_error', 'rate_limited', 'web_search_disabled']).toContain(searchResult.code);
    }

    const fetchResult = await fetch.fetch({ url: 'https://example.com/' });
    expect(typeof fetchResult).toBe('string');
    if (typeof fetchResult !== 'string') return;
    expect(fetchResult.toLowerCase()).toContain('example');
  }, 60_000);
});
