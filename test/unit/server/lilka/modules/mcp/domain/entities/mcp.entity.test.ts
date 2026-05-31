import { describe, expect, it } from 'bun:test';
import { McpEntity } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';

describe('McpEntity', () => {
  it('can be instantiated', () => {
    const entity = new McpEntity();
    entity.name = 'Test';
    entity.transport = McpTransport.STDIO;
    expect(entity.name).toBe('Test');
  });
});
