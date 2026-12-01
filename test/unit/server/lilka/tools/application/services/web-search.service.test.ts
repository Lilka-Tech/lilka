import { describe, expect, it } from 'bun:test';
import { WebSearchService } from '@/server/lilka/tools/application/services/web-search.service';
import { WebSearchProviderContract } from '@/server/lilka/tools/domain/contracts/web-search-provider.contract';
import { HttpValidationService } from '@/server/lilka/tools/domain/services/http-validation.service';
import { WebOutboundRateLimiterService } from '@/server/lilka/tools/domain/services/web-outbound-rate-limiter.service';
import { WebSearchConfigService } from '@/server/lilka/tools/domain/services/web-search-config.service';
import type { WebSearchInput, WebSearchResponse } from '@/server/lilka/tools/domain/types/web-search.types';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

const logger = createPinoLoggerMock() as never;

class StubProvider extends WebSearchProviderContract {
  constructor(
    readonly id: 'searxng' | 'duckduckgo_html',
    private readonly handler: () => Promise<WebSearchResponse>,
  ) {
    super();
  }

  search(_input: WebSearchInput): Promise<WebSearchResponse> {
    return this.handler();
  }
}

function buildService(primary: 'searxng' | 'duckduckgo_html' | 'disabled', providers: { searxng?: StubProvider; ddg?: StubProvider }) {
  process.env.LILKA_WEB_SEARCH_PROVIDER = primary === 'disabled' ? 'disabled' : primary;
  if (primary === 'searxng') process.env.LILKA_SEARXNG_BASE_URL = 'https://example.com';
  const config = new WebSearchConfigService(new HttpValidationService(logger), logger);
  const rateLimiter = new WebOutboundRateLimiterService();
  return new WebSearchService(
    config,
    rateLimiter,
    providers.searxng ?? new StubProvider('searxng', async () => ({ provider: 'searxng', query: 'x', results: [] })),
    providers.ddg ?? new StubProvider('duckduckgo_html', async () => ({ provider: 'duckduckgo_html', query: 'x', results: [] })),
    logger,
  );
}

describe('WebSearchService', () => {
  it('returns disabled failure when provider mode is disabled', async () => {
    const service = buildService('disabled', {});
    const result = await service.search({ query: 'hello world' });
    expect(result).toMatchObject({ code: 'web_search_disabled' });
  });

  it('formats markdown and JSON trailer on success', async () => {
    const service = buildService('duckduckgo_html', {
      ddg: new StubProvider('duckduckgo_html', async () => ({
        provider: 'duckduckgo_html',
        query: 'test query',
        results: [{ rank: 1, title: 'A', url: 'https://example.com', snippet: 'Snippet' }],
      })),
    });
    const result = await service.search({ query: 'test query' });
    expect(typeof result).toBe('string');
    expect(result).toContain('# Web search: "test query"');
    expect(result).toContain('"schemaVersion":1');
    expect(result).toContain('https://example.com');
    delete process.env.LILKA_WEB_SEARCH_PROVIDER;
  });

  it('enforces rate limits', async () => {
    process.env.LILKA_WEB_SEARCH_RATE_LIMIT_PER_MIN = '1';
    const service = buildService('duckduckgo_html', {
      ddg: new StubProvider('duckduckgo_html', async () => ({
        provider: 'duckduckgo_html',
        query: 'q',
        results: [],
      })),
    });
    await service.search({ query: 'one two' }, { memoryPrincipal: 'principal-a' });
    const second = await service.search({ query: 'one two' }, { memoryPrincipal: 'principal-a' });
    expect(second).toMatchObject({ code: 'rate_limited' });
    delete process.env.LILKA_WEB_SEARCH_RATE_LIMIT_PER_MIN;
    delete process.env.LILKA_WEB_SEARCH_PROVIDER;
  });
});
