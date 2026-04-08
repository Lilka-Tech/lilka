import { describe, expect, it } from 'bun:test';
import { McpEntity } from '@/server/modules/lilka/mcp/domain/entities/mcp.entity';

describe('McpEntity', () => {
  it('can be instantiated', () => {
    const entity = new McpEntity();
    expect(entity).toBeInstanceOf(McpEntity);
  });
});
