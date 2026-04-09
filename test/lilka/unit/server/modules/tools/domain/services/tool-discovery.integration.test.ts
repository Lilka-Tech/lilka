import { describe, expect, it } from 'bun:test';
import { ToolDiscoveryService } from '@/server/modules/lilka/tools/domain/services/tool-discovery.service';
import { WorkspaceToolDispatcher } from '@/server/modules/lilka/tools/domain/services/workspace-tool-dispatcher.service';
import { ToolRegistry } from '@/server/modules/lilka/tools/outbound/ports/tool.registry';

describe('ToolDiscoveryService (integration with real registry)', () => {
  const registry = new ToolRegistry();
  const dispatcher = new WorkspaceToolDispatcher(registry);
  const service = new ToolDiscoveryService(registry, dispatcher);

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
    const result = await service.execute('file_read', { path: '/tmp/test' }, []);
    expect(result.error).toContain('Permission denied');
  });

  it('execute returns validation error for missing required args', async () => {
    const result = await service.execute('file_read', {}, allToolNames);
    expect(result.error).toContain('Validation error');
  });

  it('execute returns not found for nonexistent tool', async () => {
    const result = await service.execute('totally_fake_tool', {}, allToolNames);
    expect(result.error).toContain('not found');
  });
});
