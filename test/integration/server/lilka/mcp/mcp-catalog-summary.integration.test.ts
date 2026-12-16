import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { McpEntity } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import { McpRepositoryAdapter } from '@/server/lilka/mcps/outbound/adapters/mcp.repository.adapter';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import { createLilkaSqliteDataSource } from '../../../../shared/lilka-sqlite-test-db';

it('lists one MCP without hydrating tool schemas or credentials; full details remain available on selection', async () => {
  const database = await createLilkaSqliteDataSource().initialize();
  try {
    const id = randomUUID();
    const tools = Array.from({ length: 100 }, (_, index) => ({
      id: randomUUID(),
      mcpId: id,
      name: `Tool ${index}`,
      sourceName: `tool_${index}`,
      group: 'mcp',
      description: 'Tool description',
      parametersSchema: { type: 'object', description: 'Schema payload'.repeat(2000) },
    }));
    const repository = database.getRepository(McpEntity);
    await repository.save({
      id,
      name: 'Single MCP',
      transport: McpTransport.STDIO,
      command: 'node',
      args: ['server.js'],
      envData: { API_KEY: 'private-fixture' },
      tools,
      isProjectShadow: false,
    });
    const adapter = new McpRepositoryAdapter(repository, { info() {} } as never);
    const summaries = await adapter.findCatalog();
    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({ id, name: 'Single MCP', toolCount: 100, isProjectShadow: false });
    expect(summaries[0]).not.toHaveProperty('tools');
    expect(summaries[0]).not.toHaveProperty('envData');
    expect(summaries[0]).not.toHaveProperty('args');
    expect(JSON.stringify(summaries).length).toBeLessThan(500);
    expect((await adapter.findById(id as never)).tools).toHaveLength(100);
    expect((await adapter.findById(id as never)).envData).toEqual({ API_KEY: 'private-fixture' });
    await repository.update(id, { tools: [] });
    expect((await adapter.findCatalog())[0].toolCount).toBe(0);
  } finally {
    await database.destroy();
  }
});
