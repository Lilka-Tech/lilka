import { describe, expect, it, mock } from 'bun:test';
import { McpRepositoryAdapter } from '@/server/lilka/mcps/outbound/adapters/mcp.repository.adapter';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import type { UUID } from '@/server/shared/types/uuid';

describe('McpRepositoryAdapter', () => {
  it('does not log raw envData when creating MCPs', async () => {
    const info = mock((_message: string) => {});
    const logger = {
      info,
    };
    const saved = {
      id: '00000000-0000-0000-0000-000000000001' as UUID,
      name: 'Private MCP',
      transport: McpTransport.STDIO,
      envData: { API_TOKEN: 'secret-token-value' },
    };
    const repository = new McpRepositoryAdapter(
      {
        save: mock(async () => saved),
        findOne: mock(async () => saved),
      } as any,
      logger as any,
    );

    await repository.create({
      name: 'Private MCP',
      transport: McpTransport.STDIO,
      envData: { API_TOKEN: 'secret-token-value' },
    });

    const infoLogs = info.mock.calls.map((call) => call[0]).join('\n');
    expect(infoLogs).toContain('envData:object');
    expect(infoLogs).not.toContain('secret-token-value');
    expect(infoLogs).not.toContain('API_TOKEN');
  });
});
