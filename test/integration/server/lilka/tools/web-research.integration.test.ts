import { describe, expect, it } from 'bun:test';
import { WebFetchService } from '@/server/lilka/tools/application/services/web-fetch.service';
import { WebSearchService } from '@/server/lilka/tools/application/services/web-search.service';
import type { HttpFetchContract } from '@/server/lilka/tools/domain/contracts/http-fetch.contract';
import { HtmlContentExtractorService } from '@/server/lilka/tools/domain/services/html-content-extractor.service';
import { HttpValidationService } from '@/server/lilka/tools/domain/services/http-validation.service';
import { WebSearchConfigService } from '@/server/lilka/tools/domain/services/web-search-config.service';
import { WebOutboundRateLimiterService } from '@/server/lilka/tools/domain/services/web-outbound-rate-limiter.service';
import type { HttpFetchOptions, HttpFetchResponse } from '@/server/lilka/tools/domain/types/tool.types';
import { DuckDuckGoHtmlWebSearchAdapter } from '@/server/lilka/tools/outbound/adapters/duckduckgo-html-web-search.adapter';
import { SearxngWebSearchAdapter } from '@/server/lilka/tools/outbound/adapters/searxng-web-search.adapter';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { createPinoLoggerMock } from '../../../../utils/logger.mock';

const logger = createPinoLoggerMock() as never;
const searxFixture = readFileSync(join(import.meta.dir, '../../../../fixtures/web-search/searxng-sample.json'), 'utf8');
const htmlFixture = readFileSync(join(import.meta.dir, '../../../../fixtures/web-search/sample-page.html'), 'utf8');

class RoutingHttpFetch implements HttpFetchContract {
  async fetch(options: HttpFetchOptions): Promise<Result<HttpFetchResponse>> {
    if (options.url.includes('/search?')) {
      return ResultHelper.ok({ status: 200, body: searxFixture });
    }
    if (options.url.includes('example.com/article')) {
      return ResultHelper.ok({ status: 200, body: htmlFixture });
    }
    return ResultHelper.fail(new Error(`unexpected url ${options.url}`));
  }
}

describe('web research integration (offline routing)', () => {
  it('runs web_search then web_fetch end-to-end without network', async () => {
    process.env.LILKA_WEB_SEARCH_PROVIDER = 'searxng';
    process.env.LILKA_SEARXNG_BASE_URL = 'https://example.com';
    const httpFetch = new RoutingHttpFetch();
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

    const searchResult = await search.search({ query: 'lilka agents' });
    expect(typeof searchResult).toBe('string');
    expect(searchResult).toContain('https://example.com/docs/agents');

    const fetchResult = await fetch.fetch({ url: 'https://example.com/article' });
    expect(typeof fetchResult).toBe('string');
    expect(fetchResult).toContain('Integration Article');
    delete process.env.LILKA_WEB_SEARCH_PROVIDER;
    delete process.env.LILKA_SEARXNG_BASE_URL;
  });
});
