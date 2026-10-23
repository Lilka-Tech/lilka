import { describe, expect, it } from 'bun:test';
import type { HttpFetchContract } from '@/server/lilka/tools/domain/contracts/http-fetch.contract';
import { HtmlContentExtractorService } from '@/server/lilka/tools/domain/services/html-content-extractor.service';
import { HttpValidationService } from '@/server/lilka/tools/domain/services/http-validation.service';
import { WebOutboundRateLimiterService } from '@/server/lilka/tools/domain/services/web-outbound-rate-limiter.service';
import type { HttpFetchOptions, HttpFetchResponse } from '@/server/lilka/tools/domain/types/tool.types';
import { WebFetchService } from '@/server/lilka/tools/application/services/web-fetch.service';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

const logger = createPinoLoggerMock() as never;

class StubHttpFetch implements HttpFetchContract {
  async fetch(_options: HttpFetchOptions): Promise<Result<HttpFetchResponse>> {
    return ResultHelper.ok({
      status: 200,
      body: '<html><head><title>Example</title></head><body><article><p>Body text</p></article></body></html>',
    });
  }
}

function buildService(httpFetch: HttpFetchContract = new StubHttpFetch()) {
  return new WebFetchService(httpFetch, new HttpValidationService(logger), new HtmlContentExtractorService(), new WebOutboundRateLimiterService(), logger);
}

describe('WebFetchService', () => {
  it('returns markdown-like text for a public URL', async () => {
    const result = await buildService().fetch({ url: 'https://example.com/page' });
    expect(typeof result).toBe('string');
    expect(result).toContain('# Example');
    expect(result).toContain('Body text');
  });

  it('blocks localhost URLs', async () => {
    const result = await buildService().fetch({ url: 'http://127.0.0.1/private' });
    expect(result).toMatchObject({ code: 'fetch_blocked' });
  });

  it('respects disabled flag', async () => {
    process.env.LILKA_WEB_FETCH_DISABLED = 'true';
    const result = await buildService().fetch({ url: 'https://example.com/page' });
    expect(result).toMatchObject({ code: 'web_fetch_disabled' });
    delete process.env.LILKA_WEB_FETCH_DISABLED;
  });
});
