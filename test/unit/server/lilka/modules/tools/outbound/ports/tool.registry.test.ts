import { describe, expect, it } from 'bun:test';
import type {
  HttpFetchContract,
  HttpFetchOptions,
  HttpFetchResponse,
} from '@/server/lilka/tools/domain/contracts/http-fetch.contract';
import { ToolRegistry } from '@/server/lilka/tools/outbound/ports/tool.registry';
import { type Result, ResultHelper } from '@/server/shared/helpers/result.helper';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

class StubHttpFetch implements HttpFetchContract {
  async fetch(_options: HttpFetchOptions): Promise<Result<HttpFetchResponse>> {
    return ResultHelper.ok({ status: 200, body: '' });
  }
}

describe('ToolRegistry', () => {
  it('has built-in tools loaded', () => {
    const registry = new ToolRegistry(createPinoLoggerMock() as any, new StubHttpFetch());
    const all = registry.getAll();

    expect(all.file_read).toBeDefined();
    expect(all.file_write).toBeDefined();
    expect(all.git_status).toBeDefined();
    expect(all.calculate).toBeDefined();
    expect(all.http_request).toBeDefined();
  });

  it('registers and unregisters tools', () => {
    const registry = new ToolRegistry(createPinoLoggerMock() as any, new StubHttpFetch());

    registry.register('custom_tool', {
      name: 'custom_tool',
      description: 'A custom tool',
      group: 'system',
      parametersSchema: {},
      execute: async () => 'done',
    });

    expect(registry.get('custom_tool')).toBeDefined();

    registry.unregister('custom_tool');
    expect(registry.get('custom_tool')).toBeUndefined();
  });

  it('returns all values', () => {
    const registry = new ToolRegistry(createPinoLoggerMock() as any, new StubHttpFetch());
    const values = registry.values();
    expect(values.length).toBeGreaterThan(0);
  });
});
