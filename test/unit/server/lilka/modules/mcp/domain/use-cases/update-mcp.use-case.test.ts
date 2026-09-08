import { afterEach, describe, expect, it } from 'bun:test';
import { McpSecurityPolicyService } from '@/server/lilka/mcps/domain/services/mcp-security-policy.service';
import { UpdateMcpUseCase } from '@/server/lilka/mcps/domain/use-cases/update-mcp.use-case';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import type { UUID } from '@/server/shared/types/uuid';

const mcpId = '00000000-0000-0000-0000-000000000111' as UUID;
const logger = { info: () => {}, debug: () => {} } as any;
const ORIGINAL_ALLOWLIST = process.env.LILKA_MCP_STDIO_ALLOWLIST;

afterEach(() => {
  if (ORIGINAL_ALLOWLIST === undefined) delete process.env.LILKA_MCP_STDIO_ALLOWLIST;
  else process.env.LILKA_MCP_STDIO_ALLOWLIST = ORIGINAL_ALLOWLIST;
});

describe('UpdateMcpUseCase', () => {
  it('validates the merged MCP config before persisting partial updates', async () => {
    const current = {
      id: mcpId,
      name: 'Existing',
      transport: McpTransport.STDIO,
      command: 'node',
      tools: [],
    };
    let updated: unknown;
    const useCase = new UpdateMcpUseCase(
      logger,
      {
        findById: async () => current,
        update: async (_id: UUID, data: unknown) => {
          updated = data;
          return { ...current, ...(data as object) };
        },
      } as any,
      { isConnected: () => false, disconnect: async () => {} } as any,
      new McpSecurityPolicyService(),
    );
    process.env.LILKA_MCP_STDIO_ALLOWLIST = 'node';

    await useCase.execute(mcpId, { envData: { API_TOKEN: 'safe' } });

    expect(updated).toMatchObject({ command: 'node', envData: { API_TOKEN: 'safe' }, transport: McpTransport.STDIO });
  });

  it('rejects unsafe partial updates after merging with the existing transport', async () => {
    const useCase = new UpdateMcpUseCase(
      logger,
      {
        findById: async () => ({
          id: mcpId,
          name: 'Existing',
          transport: McpTransport.STDIO,
          command: 'node',
          tools: [],
        }),
        update: async () => {
          throw new Error('update should not be called');
        },
      } as any,
      { isConnected: () => false, disconnect: async () => {} } as any,
      new McpSecurityPolicyService(),
    );
    process.env.LILKA_MCP_STDIO_ALLOWLIST = 'node';

    await expect(useCase.execute(mcpId, { command: 'sh' })).rejects.toThrow('not allowed');
    await expect(useCase.execute(mcpId, { envData: { PATH: '/bin' } })).rejects.toThrow('not allowed');
  });
});

describe('MCP name validation preserves a connected runtime', () => {
  it('rejects blank and colliding names before disconnecting, deleting tools or updating storage', async () => {
    const current = { id: mcpId, name: 'Original', originProjectId: null, transport: McpTransport.STDIO, command: 'node', tools: [] };
    const effects: string[] = [];
    const useCase = new UpdateMcpUseCase(
      logger,
      {
        findById: async () => current,
        findAll: async () => [
          current,
          { id: 'other', name: 'Taken', originProjectId: null },
          { id: 'foreign', name: 'Other scope', originProjectId: 'project-b' },
        ],
        update: async (_id: string, data: object) => {
          effects.push('write');
          return { ...current, ...data };
        },
      } as any,
      {
        isConnected: () => true,
        disconnect: async () => {
          effects.push('disconnect');
        },
      } as any,
      new McpSecurityPolicyService(),
    );
    process.env.LILKA_MCP_STDIO_ALLOWLIST = 'node';
    for (const name of ['   ', ' taken ']) await expect(useCase.execute(mcpId, { name })).rejects.toThrow();
    expect(effects).toEqual([]);
    const saved = await useCase.execute(mcpId, { name: ' Other scope ' });
    expect(saved.name).toBe('Other scope');
    expect(effects).toEqual(['write', 'disconnect']);
    expect(saved.tools).toEqual([]);
  });
});
