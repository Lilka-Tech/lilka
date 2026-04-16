import { describe, expect, it } from 'bun:test';
import type { HttpFetchContract, HttpFetchOptions, HttpFetchResponse } from '@/server/lilka/tools/domain/contracts/http-fetch.contract';
import { ToolDiscoveryService } from '@/server/lilka/tools/domain/services/tool-discovery.service';
import { WorkspaceToolDispatcher } from '@/server/lilka/tools/domain/services/workspace-tool-dispatcher.service';
import { ToolRegistryAdapter } from '@/server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { HttpToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/general-tools/http.tool';
import { FileOpsToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/file-system-tools/file-ops.config';
import { FileReadToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/file-system-tools/file-read.config';
import { FileWriteToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/file-system-tools/file-write.config';
import { DirToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/file-system-tools/dir.config';
import { GitToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/git-tools/git.tool';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

class StubHttpFetch implements HttpFetchContract {
  async fetch(_options: HttpFetchOptions): Promise<Result<HttpFetchResponse>> {
    return ResultHelper.ok({ status: 200, body: '' });
  }
}

class MockHttpToolsProvider {
  build() {
    return {};
  }
}

class MockFileOpsToolsProvider {
  build() {
    return {};
  }
}

class MockFileReadToolsProvider {
  build() {
    return {};
  }
}

class MockFileWriteToolsProvider {
  build() {
    return {};
  }
}

class MockDirToolsProvider {
  build() {
    return {};
  }
}

class MockGitToolsProvider {
  build() {
    return {};
  }
}

describe('ToolDiscoveryService (integration with real registry)', () => {
  const registry = new ToolRegistryAdapter(
    createPinoLoggerMock() as any,
    new MockHttpToolsProvider() as unknown as HttpToolsProvider,
    new MockFileOpsToolsProvider() as unknown as FileOpsToolsProvider,
    new MockFileReadToolsProvider() as unknown as FileReadToolsProvider,
    new MockFileWriteToolsProvider() as unknown as FileWriteToolsProvider,
    new MockDirToolsProvider() as unknown as DirToolsProvider,
    new MockGitToolsProvider() as unknown as GitToolsProvider,
  );
  const dispatcher = new WorkspaceToolDispatcher(createPinoLoggerMock() as any, registry);
  const service = new ToolDiscoveryService(createPinoLoggerMock() as any, registry, dispatcher);

  const allToolNames = registry.values().map((t) => t.name);

  it('search finds real tools by keyword', () => {
    const results = service.search('file', false, allToolNames);
    expect(results.length).toBeGreaterThan(0);
    expect(results.some((r) => r.name.includes('file'))).toBe(true);
  });

  it('search returns schemas when requested', () => {
    const results = service.search('file_read', true, allToolNames);
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].parameters).toBeDefined();
  });

  it('search respects permissions filter', () => {
    const results = service.search('file', false, ['file_read']);
    expect(results.every((r) => r.name === 'file_read')).toBe(true);
  });

  it('execute returns permission error for unpermitted tool', async () => {
    const result = (await service.execute('file_read', { path: '/tmp/test' }, [])) as { error: string };
    expect(result.error).toContain('Permission denied');
  });

  it('execute returns validation error for missing required args', async () => {
    const result = (await service.execute('file_read', {}, allToolNames)) as { error: string };
    expect(result.error).toContain('Validation error');
  });

  it('execute returns not found for nonexistent tool', async () => {
    const result = (await service.execute('totally_fake_tool', {}, allToolNames)) as { error: string };
    expect(result.error).toContain('not found');
  });
});
