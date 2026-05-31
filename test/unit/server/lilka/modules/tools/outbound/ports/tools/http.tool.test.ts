import { describe, expect, it } from 'bun:test';
import type { HttpFetchContract } from '@/server/lilka/tools/domain/contracts/http-fetch.contract';
import { HttpValidationService } from '@/server/lilka/tools/domain/services/http-validation.service';
import type { HttpFetchOptions, HttpFetchResponse } from '@/server/lilka/tools/domain/types/tool.types';
import { HttpToolsProvider } from '@/server/lilka/tools/outbound/tools/system/general/http.tools';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { createPinoLoggerMock } from '../../../../../../../../utils/logger.mock';

class StubHttpFetch implements HttpFetchContract {
  public lastOptions: HttpFetchOptions | null = null;
  public response: Result<HttpFetchResponse> = ResultHelper.ok({
    status: 200,
    body: 'ok',
  });

  async fetch(options: HttpFetchOptions, _abortSignal?: AbortSignal): Promise<Result<HttpFetchResponse>> {
    this.lastOptions = options;
    return this.response;
  }
}

const buildProvider = (httpFetch: HttpFetchContract) => new HttpToolsProvider(httpFetch, new HttpValidationService(createPinoLoggerMock() as any));

describe('HttpToolsProvider', () => {
  it('produces http_request tool bound to the contract', () => {
    const tools = buildProvider(new StubHttpFetch()).build();
    expect(tools.http_request).toBeDefined();
    expect(tools.http_request.name).toBe('http_request');
  });

  it('has correct parameter schema', () => {
    const tools = buildProvider(new StubHttpFetch()).build();
    const schema = tools.http_request.parametersSchema as { required: string[]; properties: Record<string, { enum?: string[] }> };
    expect(schema.required).toContain('url');
    expect(schema.properties.method.enum).toContain('GET');
    expect(schema.properties.method.enum).toContain('POST');
  });

  it('delegates execution to the injected HttpFetchContract', async () => {
    const stub = new StubHttpFetch();
    stub.response = ResultHelper.ok({ status: 201, body: 'hello' });

    const tools = buildProvider(stub).build();
    const result = await tools.http_request.execute?.({
      url: 'https://example.com/api',
      method: 'POST',
      headers: { 'X-Custom': '1' },
      body: '{"a":1}',
    });

    expect(stub.lastOptions?.url).toBe('https://example.com/api');
    expect(stub.lastOptions?.method).toBe('POST' as any);
    expect(stub.lastOptions?.timeoutMs).toBe(30_000);
    expect(result).toContain('Status: 201');
    expect(result).toContain('hello');
  });

  it('wraps contract failures into thrown errors', async () => {
    const stub = new StubHttpFetch();
    stub.response = ResultHelper.fail(new Error('boom'));

    const tools = buildProvider(stub).build();
    await expect(tools.http_request.execute?.({ url: 'https://example.com' })).rejects.toThrow('HTTP request failed: boom');
  });
});
