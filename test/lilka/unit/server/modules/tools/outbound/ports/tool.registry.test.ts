import { describe, expect, it } from 'bun:test';
import { ToolRegistry } from '@/server/modules/lilka/tools/outbound/ports/tool.registry';

describe('ToolRegistry', () => {
  it('has built-in tools loaded', () => {
    const registry = new ToolRegistry();
    const all = registry.getAll();

    expect(all.file_read).toBeDefined();
    expect(all.file_write).toBeDefined();
    expect(all.git_status).toBeDefined();
    expect(all.calculate).toBeDefined();
    expect(all.http_request).toBeDefined();
  });

  it('registers and unregisters tools', () => {
    const registry = new ToolRegistry();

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
    const registry = new ToolRegistry();
    const values = registry.values();
    expect(values.length).toBeGreaterThan(0);
  });
});
