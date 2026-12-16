import { describe, expect, it, mock } from 'bun:test';
import { registerTool, registerTools } from '@/server/lilka/tools/outbound/tools/register-tool';

function buildRegistryMock() {
  const store = new Map<string, unknown>();
  return {
    register: mock((name: string, tool: unknown) => {
      store.set(name, tool);
    }),
    store,
  } as any;
}

function buildTool(name: string) {
  return { name, description: `desc-${name}`, group: 'system', parametersSchema: {}, execute: async () => name } as any;
}

describe('registerTool', () => {
  it('registers a single tool under its own name', () => {
    const registry = buildRegistryMock();
    const tool = buildTool('file_read');

    registerTool(registry, tool);

    expect(registry.register).toHaveBeenCalledWith('file_read', tool);
    expect(registry.store.get('file_read')).toBe(tool);
  });
});

describe('registerTools', () => {
  it('registers every tool in the list, preserving order', () => {
    const registry = buildRegistryMock();
    const tools = [buildTool('a'), buildTool('b'), buildTool('c')];

    registerTools(registry, tools);

    expect(registry.register).toHaveBeenCalledTimes(3);
    expect(registry.register.mock.calls.map((call: unknown[]) => call[0])).toEqual(['a', 'b', 'c']);
  });

  it('does nothing for an empty list', () => {
    const registry = buildRegistryMock();

    registerTools(registry, []);

    expect(registry.register).not.toHaveBeenCalled();
  });
});
