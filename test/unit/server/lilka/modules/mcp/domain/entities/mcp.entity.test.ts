import { describe, expect, it } from 'bun:test';
import { McpEntity } from '@/server/lilka/mcps/domain/entities/mcp.entity';

describe('McpEntity', () => {
  it('can be instantiated', () => {
    const entity = new McpEntity();
    entity.name = 'Test';
    entity.transport = 'stdio';
    expect(entity.name).toBe('Test');
  });
});
