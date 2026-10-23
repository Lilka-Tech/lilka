import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'bun:test';
import type { HttpFetchContract } from '@/server/lilka/tools/domain/contracts/http-fetch.contract';
import { WebSearchConfigService } from '@/server/lilka/tools/domain/services/web-search-config.service';
import { HttpValidationService } from '@/server/lilka/tools/domain/services/http-validation.service';
import type { HttpFetchOptions, HttpFetchResponse } from '@/server/lilka/tools/domain/types/tool.types';
import { SearxngWebSearchAdapter } from '@/server/lilka/tools/outbound/adapters/searxng-web-search.adapter';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const fixture = readFileSync(join(import.meta.dir, '../../../../../../fixtures/web-search/searxng-sample.json'), 'utf8');
const logger = createPinoLoggerMock() as never;

class StubHttpFetch implements HttpFetchContract {
  async fetch(_options: HttpFetchOptions): Promise<Result<HttpFetchResponse>> {
    return ResultHelper.ok({ status: 200, body: fixture });
  }
}

describe('SearxngWebSearchAdapter', () => {
  it('maps JSON results and filters invalid URLs', async () => {
    process.env.LILKA_SEARXNG_BASE_URL = 'https://search.example.com';
    process.env.LILKA_WEB_SEARCH_PROVIDER = 'searxng';
    const config = new WebSearchConfigService(new HttpValidationService(logger), logger);
    const adapter = new SearxngWebSearchAdapter(new StubHttpFetch(), config);
    const response = await adapter.search({ query: 'lilka agents' }, { maxResults: 5, userAgent: 'test', searxngBaseUrl: 'https://search.example.com' });
    expect(response.provider).toBe('searxng');
    expect(response.results).toHaveLength(2);
    expect(response.results[0]?.url).toBe('https://example.com/docs/agents');
    delete process.env.LILKA_SEARXNG_BASE_URL;
    delete process.env.LILKA_WEB_SEARCH_PROVIDER;
  });
});
