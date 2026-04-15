import { describe, expect, it } from 'bun:test';
import type {
  HttpFetchContract,
  HttpFetchOptions,
  HttpFetchResponse,
} from '@/server/lilka/tools/domain/contracts/http-fetch.contract';
import { createHttpTools } from '@/server/lilka/tools/outbound/registry/tools/general-tools/http.tool';
import { type Result, ResultHelper } from '@/server/shared/helpers/result.helper';

class StubHttpFetch implements HttpFetchContract {
  public lastOptions: HttpFetchOptions | null = null;
  public response: Result<HttpFetchResponse> = ResultHelper.ok({
    status: 200,
    body: 'ok',
  });

  async fetch(options: HttpFetchOptions): Promise<Result<HttpFetchResponse>> {
    this.lastOptions = options;
    return this.response;
  }
}

describe('HttpTools (factory)', () => {
  it('produces http_request tool bound to the contract', () => {
    const tools = createHttpTools(new StubHttpFetch());
    expect(tools.http_request).toBeDefined();
    expect(tools.http_request.name).toBe('http_request');
  });

  it('has correct parameter schema', () => {
    const tools = createHttpTools(new StubHttpFetch());
    const schema = tools.http_request.parametersSchema;
    expect(schema.required).toContain('url');
    expect(schema.properties.method.enum).toContain('GET');
    expect(schema.properties.method.enum).toContain('POST');
  });

  it('delegates execution to the injected HttpFetchContract', async () => {
    const stub = new StubHttpFetch();
    stub.response = ResultHelper.ok({ status: 201, body: 'hello' });

    const tools = createHttpTools(stub);
    const result = await tools.http_request.execute?.({
      url: 'https://example.com/api',
      method: 'POST',
      headers: { 'X-Custom': '1' },
      body: '{"a":1}',
    });

    expect(stub.lastOptions?.url).toBe('https://example.com/api');
    expect(stub.lastOptions?.method).toBe('POST');
    expect(stub.lastOptions?.timeoutMs).toBe(30_000);
    expect(result).toContain('Status: 201');
    expect(result).toContain('hello');
  });

  it('wraps contract failures into thrown errors', async () => {
    const stub = new StubHttpFetch();
    stub.response = ResultHelper.fail(new Error('boom'));

    const tools = createHttpTools(stub);
    await expect(tools.http_request.execute?.({ url: 'https://example.com' })).rejects.toThrow(
      'HTTP request failed: boom',
    );
  });
});
