import { describe, expect, it, mock } from 'bun:test';
import { ExecuteMcpToolUseCase } from '@/server/lilka/mcps/domain/use-cases/execute-mcp-tool.use-case';
import type { UUID } from '@/server/shared/types/uuid';

const mcpId = '00000000-0000-0000-0000-000000000001' as UUID;

const createLogger = () => ({
  info: mock(() => {}),
  error: mock(() => {}),
});

describe('ExecuteMcpToolUseCase', () => {
  it('redacts secrets from MCP execution errors before logging and returning them', async () => {
    const logger = createLogger();
    const useCase = new ExecuteMcpToolUseCase(
      logger as any,
      {
        findByName: mock(async () => ({
          mcpId,
          name: 'server_secretTool',
          sourceName: 'secretTool',
          description: '',
          group: 'mcp',
          parametersSchema: {},
        })),
      } as any,
      {
        isConnected: mock(() => true),
        callTool: mock(async () => {
          throw new Error('failed with Bearer abcdefghijklmnopqrstuvwxyz');
        }),
      } as any,
    );

    const result = await useCase.execute('server_secretTool', { token: 'sk-supersecretvalue123456' });

    expect(result).toEqual({ success: false, code: 'MCP_TOOL_EXECUTION_FAILED', error: 'Execution error: failed with <redacted>' });
    const errorLogs = (logger.error.mock.calls as unknown[][]).map((call) => String(call[0])).join('\n');
    expect(errorLogs).toContain('failed with <redacted>');
    expect(errorLogs).not.toContain('abcdefghijklmnopqrstuvwxyz');
    expect(errorLogs).not.toContain('sk-supersecretvalue123456');
  });
});

it.each(['missing', 'disconnected'] as const)('returns an explicit execution envelope for %s MCP tools', async (reason) => {
  const useCase = new ExecuteMcpToolUseCase(
    createLogger() as any,
    { findByName: async () => (reason === 'missing' ? null : { mcpId, sourceName: 'lookup' }) } as any,
    { isConnected: () => false } as any,
  );
  expect(await useCase.execute('fixture_lookup', {})).toMatchObject({
    success: false,
    code: reason === 'missing' ? 'MCP_TOOL_NOT_FOUND' : 'MCP_SERVER_DISCONNECTED',
  });
});
