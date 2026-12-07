import { describe, expect, it } from 'bun:test';
import { WorkspaceToolDispatcher } from '@/server/lilka/tools/application/services/workspace-tool-dispatcher.service';
import { ToolDiscoveryService } from '@/server/lilka/tools/domain/services/tool-discovery.service';
import { ToolRegistryAdapter } from '@/server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { DirToolsProvider } from '@/server/lilka/tools/outbound/tools/system/filesystem/dir.tools';
import { FileOpsToolsProvider } from '@/server/lilka/tools/outbound/tools/system/filesystem/file-ops.tools';
import { FileReadToolsProvider } from '@/server/lilka/tools/outbound/tools/system/filesystem/file-read.tools';
import { FileWriteToolsProvider } from '@/server/lilka/tools/outbound/tools/system/filesystem/file-write.tools';
import { HttpToolsProvider } from '@/server/lilka/tools/outbound/tools/system/general/http.tools';
import { GitToolsProvider } from '@/server/lilka/tools/outbound/tools/system/git/git.tools';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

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
  // Wire the real FileReadToolsProvider so `file_read` (and siblings) are actually
  // registered — the tests assert against real file-tool names to exercise the
  // search/execute pipeline end-to-end. Other providers remain mocked because
  // the assertions don't depend on their tools.
  const fileValidator = new FileValidationService(createPinoLoggerMock() as any);
  const fileReadProvider = new FileReadToolsProvider(fileValidator);

  const registry = new ToolRegistryAdapter(
    new MockHttpToolsProvider() as unknown as HttpToolsProvider,
    { build: () => ({}) } as any, // webSearchToolsProvider
    { build: () => ({}) } as any, // webFetchToolsProvider
    new MockFileOpsToolsProvider() as unknown as FileOpsToolsProvider,
    fileReadProvider,
    new MockFileWriteToolsProvider() as unknown as FileWriteToolsProvider,
    new MockDirToolsProvider() as unknown as DirToolsProvider,
    new MockGitToolsProvider() as unknown as GitToolsProvider,
    { build: () => ({}) } as any, // shellToolsProvider
    { build: () => ({}) } as any, // shellCommandsToolsProvider
    { build: () => ({}) } as any, // computerUseToolsProvider
    { build: () => ({}) } as any, // codeToolsProvider
    { build: () => ({}) } as any, // astGrepToolsProvider
    { build: () => ({}) } as any, // lspToolsProvider
    { build: () => ({}) } as any, // transcriptionToolsProvider
    { build: () => ({}) } as any, // officeToolsProvider
    { build: () => ({}) } as any, // codeModeToolsProvider
  );
  const dispatcher = new WorkspaceToolDispatcher(createPinoLoggerMock() as any, registry);
  const mcpToolClient = {
    listTools: async () => [],
    executeTool: async () => ({ error: 'MCP not configured in this test' }),
  } as any;
  const service = new ToolDiscoveryService(createPinoLoggerMock() as any, registry, dispatcher, mcpToolClient);

  const allToolNames = registry.values().map((t) => t.name);

  it('search finds real tools by keyword', async () => {
    const results = await service.search('file', false, allToolNames);
    expect(results.length).toBeGreaterThan(0);
    expect(results.some((r) => r.name.includes('file'))).toBe(true);
  });

  it('search returns schemas when requested', async () => {
    const results = await service.search('file_read', true, allToolNames);
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].parameters).toBeDefined();
  });

  it('search respects permissions filter', async () => {
    const results = await service.search('file', false, ['file_read']);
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
