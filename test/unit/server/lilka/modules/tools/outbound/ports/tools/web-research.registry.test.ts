import { describe, expect, it } from 'bun:test';
import { WebFetchService } from '@/server/lilka/tools/application/services/web-fetch.service';
import { WebSearchService } from '@/server/lilka/tools/application/services/web-search.service';
import type { HttpFetchContract } from '@/server/lilka/tools/domain/contracts/http-fetch.contract';
import { HtmlContentExtractorService } from '@/server/lilka/tools/domain/services/html-content-extractor.service';
import { HttpValidationService } from '@/server/lilka/tools/domain/services/http-validation.service';
import { WebOutboundRateLimiterService } from '@/server/lilka/tools/domain/services/web-outbound-rate-limiter.service';
import { WebSearchConfigService } from '@/server/lilka/tools/domain/services/web-search-config.service';
import { DuckDuckGoHtmlWebSearchAdapter } from '@/server/lilka/tools/outbound/adapters/duckduckgo-html-web-search.adapter';
import { SearxngWebSearchAdapter } from '@/server/lilka/tools/outbound/adapters/searxng-web-search.adapter';
import { HttpToolsProvider } from '@/server/lilka/tools/outbound/tools/system/general/http.tools';
import { WebFetchToolsProvider } from '@/server/lilka/tools/outbound/tools/system/general/web-fetch.tools';
import { WEB_FETCH_TOOL_NAME, WEB_SEARCH_TOOL_NAME } from '@/server/lilka/tools/outbound/tools/system/general/web-research.constants';
import { WebSearchToolsProvider } from '@/server/lilka/tools/outbound/tools/system/general/web-search.tools';
import { createPinoLoggerMock } from '../../../../../../../../utils/logger.mock';

class NoopHttpFetch implements HttpFetchContract {
  async fetch() {
    return [null, new Error('noop')] as const;
  }
}

describe('Web research registry tools', () => {
  it('registers web_search and web_fetch as selectable system read-only tools', () => {
    const logger = createPinoLoggerMock() as never;
    const httpFetch = new NoopHttpFetch();
    const config = new WebSearchConfigService(new HttpValidationService(logger), logger);
    const limiter = new WebOutboundRateLimiterService();
    const searchService = new WebSearchService(
      config,
      limiter,
      new SearxngWebSearchAdapter(httpFetch, config),
      new DuckDuckGoHtmlWebSearchAdapter(httpFetch, config),
      logger,
    );
    const fetchService = new WebFetchService(httpFetch, new HttpValidationService(logger), new HtmlContentExtractorService(), limiter, logger);

    const tools = {
      ...new HttpToolsProvider(httpFetch, new HttpValidationService(logger)).build(),
      ...new WebSearchToolsProvider(searchService).build(),
      ...new WebFetchToolsProvider(fetchService).build(),
    };

    expect(tools[WEB_SEARCH_TOOL_NAME]?.readOnly).toBe(true);
    expect(tools[WEB_FETCH_TOOL_NAME]?.readOnly).toBe(true);
    expect(tools[WEB_SEARCH_TOOL_NAME]?.group).toBe('system');
    expect(tools[WEB_FETCH_TOOL_NAME]?.group).toBe('system');
  });
});
