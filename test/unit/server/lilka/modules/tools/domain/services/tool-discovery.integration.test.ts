import { describe, expect, it } from 'bun:test';
import { WorkspaceToolDispatcher } from '@/server/lilka/tools/application/services/workspace-tool-dispatcher.service';
import { ToolDiscoveryService } from '@/server/lilka/tools/domain/services/tool-discovery.service';
import { ToolRegistryAdapter } from '@/server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { HttpToolsProvider } from '@/server/lilka/tools/outbound/tools/system/general/http.tools';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

class MockHttpToolsProvider {
  build() {
    return {};
  }
}

describe('ToolDiscoveryService (integration with real registry)', () => {
  // The filesystem tools now come from DotAgents, so the test registers a real
  // file_read definition directly to exercise the search/execute pipeline.
  const registry = new ToolRegistryAdapter(
    new MockHttpToolsProvider() as unknown as HttpToolsProvider,
    { build: () => ({}) } as any, // codeToolsProvider
    { build: () => ({}) } as any, // astGrepToolsProvider
  );
  registry.register('file_read', {
    name: 'file_read',
    description: 'Read a file',
    group: 'filesystem',
    parametersSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
    execute: async (input: unknown) => 'content:' + String((input as { path?: string }).path ?? ''),
  });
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
