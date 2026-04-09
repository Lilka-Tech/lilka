import { describe, expect, it } from 'bun:test';
import { ToolAdapter } from '@/server/modules/lilka/tools/outbound/adapters/tool.adapter';

describe('ToolAdapter', () => {
  it('returns undefined when agent has no tool permissions', () => {
    const adapter = new ToolAdapter(
      { warn: () => {}, error: () => {} } as any,
      { get: () => undefined } as any,
    );

    const result = adapter.buildTools({ toolPermissions: [] } as any);
    expect(result).toBeUndefined();
  });

  it('returns undefined when agent has undefined tool permissions', () => {
    const adapter = new ToolAdapter(
      { warn: () => {}, error: () => {} } as any,
      { get: () => undefined } as any,
    );

    const result = adapter.buildTools({} as any);
    expect(result).toBeUndefined();
  });
});
