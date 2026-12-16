import { describe, expect, it } from 'bun:test';
import type { TranscriptionService } from '@/server/lilka/tools/application/services/transcription.service';
import type { HttpFetchContract } from '@/server/lilka/tools/domain/contracts/http-fetch.contract';
import { HttpValidationService } from '@/server/lilka/tools/domain/services/http-validation.service';
import type { HttpFetchOptions, HttpFetchResponse } from '@/server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@/server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { AstGrepToolsProvider } from '@/server/lilka/tools/outbound/tools/system/code/ast-grep.tools';
import { CodeToolsProvider } from '@/server/lilka/tools/outbound/tools/system/code/code.tools';
import { HttpToolsProvider } from '@/server/lilka/tools/outbound/tools/system/general/http.tools';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import type { Result } from '@/server/shared/types/result-helper.type';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

class StubHttpFetch implements HttpFetchContract {
  async fetch(_options: HttpFetchOptions): Promise<Result<HttpFetchResponse>> {
    return ResultHelper.ok({ status: 200, body: '' });
  }
}

const buildRegistry = () => {
  const loggerMock = createPinoLoggerMock() as any;
  const httpValidator = new HttpValidationService(loggerMock);
  const fileValidator = new FileValidationService(loggerMock);
  const httpFetch = new StubHttpFetch();

  const httpTools = new HttpToolsProvider(httpFetch, httpValidator);

  const codeTools = new CodeToolsProvider();
  const astGrepTools = new AstGrepToolsProvider();
  return new ToolRegistry(httpTools, codeTools, astGrepTools);
};

describe('ToolRegistryAdapter', () => {
  it('has built-in tools loaded', () => {
    const registry = buildRegistry();
    const all = registry.getAll();

    expect(all.calculate).toBeDefined();
    expect(all.http_request).toBeDefined();
    expect(all.browse_open).toBeUndefined();
  });

  it('get() looks up a single tool by name and returns undefined for unknown names', () => {
    const registry = buildRegistry();
    expect(registry.get('http_request')?.name).toBe('http_request');
    expect(registry.get('does_not_exist')).toBeUndefined();
  });

  it('registers and unregisters tools', () => {
    const registry = buildRegistry();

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

  it('registering a tool under an existing name overwrites it', () => {
    const registry = buildRegistry();
    const original = registry.get('calculate');
    expect(original).toBeDefined();

    registry.register('calculate', {
      name: 'calculate',
      description: 'overridden',
      group: 'general',
      parametersSchema: {},
      execute: async () => 'overridden result',
    });

    expect(registry.get('calculate')?.description).toBe('overridden');
  });

  it('returns all values as a non-empty array matching getAll()', () => {
    const registry = buildRegistry();
    const values = registry.values();
    const all = registry.getAll();

    expect(values.length).toBeGreaterThan(0);
    expect(values.length).toBe(Object.keys(all).length);
    expect(values).toContainEqual(all.http_request);
  });
});
