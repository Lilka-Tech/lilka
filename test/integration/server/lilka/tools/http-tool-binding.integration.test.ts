import 'reflect-metadata';
import { describe, expect, it } from 'bun:test';
import type { HttpAuthBindingResolverContract } from '@/server/lilka/tools/domain/contracts/http-auth-binding-resolver.contract';
import type { HttpFetchContract } from '@/server/lilka/tools/domain/contracts/http-fetch.contract';
import { HttpValidationService } from '@/server/lilka/tools/domain/services/http-validation.service';
import type { HttpFetchOptions, HttpFetchResponse } from '@/server/lilka/tools/domain/types/tool.types';
import { HttpToolsProvider } from '@/server/lilka/tools/outbound/tools/system/general/http.tools';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { createPinoLoggerMock } from '../../../../utils/logger.mock';

class MockHttpFetch implements HttpFetchContract {
  calls: HttpFetchOptions[] = [];

  async fetch(options: HttpFetchOptions): Promise<Result<HttpFetchResponse>> {
    this.calls.push(options);
    return ResultHelper.ok({ status: 200, body: '{"kind":"context-compression/v1","summary":"bounded"}' });
  }
}

const binding = {
  version: 1,
  auth: [{ ref: 'compressorApiToken', target: { kind: 'header', name: 'Authorization', scheme: 'bearer' } }],
} as const;

describe('declarative HTTP tool binding', () => {
  it('resolves auth inside the trusted boundary and overrides model-supplied auth', async () => {
    const fetch = new MockHttpFetch();
    const resolved: Array<{ ref: string; projectId?: string | null }> = [];
    const resolver: HttpAuthBindingResolverContract = {
      resolve: async (ref, scope) => {
        resolved.push({ ref, projectId: scope?.projectId });
        return 'fixture-secret-value';
      },
    };
    const provider = new HttpToolsProvider(fetch, new HttpValidationService(createPinoLoggerMock() as never), resolver);
    const tool = provider.build(binding).http_request;

    const output = await tool.execute!(
      { url: 'https://compressor.example.test/v1/compress', headers: { authorization: 'Bearer model-controlled' } },
      undefined,
      { projectId: 'project-a' },
    );

    expect(resolved).toEqual([{ ref: 'compressorApiToken', projectId: 'project-a' }]);
    expect(fetch.calls).toHaveLength(1);
    expect(fetch.calls[0]?.headers).toEqual({ Authorization: 'Bearer fixture-secret-value' });
    expect(output).toContain('context-compression/v1');
    expect(JSON.stringify(tool.httpBinding)).toContain('compressorApiToken');
    expect(JSON.stringify(tool.httpBinding)).not.toContain('fixture-secret-value');
  });

  it('fails closed before dispatch when an auth binding has no resolver', async () => {
    const fetch = new MockHttpFetch();
    const provider = new HttpToolsProvider(fetch, new HttpValidationService(createPinoLoggerMock() as never));
    const tool = provider.build(binding).http_request;

    await expect(tool.execute!({ url: 'https://compressor.example.test/v1/compress' })).rejects.toThrow('HTTP auth binding resolver is unavailable');
    expect(fetch.calls).toHaveLength(0);
  });

  it('rejects unsafe or duplicate auth targets while constructing the tool', () => {
    const provider = new HttpToolsProvider(new MockHttpFetch(), new HttpValidationService(createPinoLoggerMock() as never));
    expect(() =>
      provider.build({
        version: 1,
        auth: [{ ref: 'token', target: { kind: 'header', name: 'Host', scheme: 'raw' } }],
      }),
    ).toThrow('Invalid HTTP auth target header');
    expect(() =>
      provider.build({
        version: 1,
        auth: [
          { ref: 'one', target: { kind: 'header', name: 'Authorization' } },
          { ref: 'two', target: { kind: 'header', name: 'authorization' } },
        ],
      }),
    ).toThrow('Duplicate HTTP auth target header');
  });
});
