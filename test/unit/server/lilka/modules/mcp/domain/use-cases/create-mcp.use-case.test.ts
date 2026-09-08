import { afterEach, describe, expect, it } from 'bun:test';
import { BadRequestException } from '@nestjs/common';
import { McpSecurityPolicyService } from '@/server/lilka/mcps/domain/services/mcp-security-policy.service';
import { CreateMcpUseCase } from '@/server/lilka/mcps/domain/use-cases/create-mcp.use-case';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import type { UUID } from '@/server/shared/types/uuid';

const mcpId = '00000000-0000-0000-0000-000000000001' as UUID;
const ORIGINAL_ALLOWLIST = process.env.LILKA_MCP_STDIO_ALLOWLIST;

afterEach(() => {
  if (ORIGINAL_ALLOWLIST === undefined) delete process.env.LILKA_MCP_STDIO_ALLOWLIST;
  else process.env.LILKA_MCP_STDIO_ALLOWLIST = ORIGINAL_ALLOWLIST;
});

describe('CreateMcpUseCase', () => {
  it('creates an MCP without connecting', async () => {
    const useCase = new CreateMcpUseCase(
      { info: () => {}, debug: () => {} } as any,
      {
        findAll: async () => [],
        create: async (data: any) => ({ ...data, id: mcpId, tools: [] }),
      } as any,
      new McpSecurityPolicyService(),
    );
    process.env.LILKA_MCP_STDIO_ALLOWLIST = 'echo';

    const result = await useCase.execute({
      name: 'Test',
      transport: McpTransport.STDIO,
      command: 'echo',
    });

    expect(result.id).toBe(mcpId);
    expect(result.name).toBe('Test');
  });

  it('rejects a stdio MCP command outside the allowlist before persisting', async () => {
    let persisted = false;
    const useCase = new CreateMcpUseCase(
      { info: () => {}, debug: () => {} } as any,
      {
        findAll: async () => [],
        create: async (data: any) => {
          persisted = true;
          return { ...data, id: mcpId, tools: [] };
        },
      } as any,
      new McpSecurityPolicyService(),
    );
    process.env.LILKA_MCP_STDIO_ALLOWLIST = 'node';

    await expect(
      useCase.execute({
        name: 'Shell',
        transport: McpTransport.STDIO,
        command: 'sh',
      }),
    ).rejects.toThrow(BadRequestException);
    expect(persisted).toBe(false);
  });
});

it('rejects duplicate and blank MCP names before creating metadata', async () => {
  const writes: unknown[] = [];
  const useCase = new CreateMcpUseCase(
    { info() {} } as any,
    {
      findAll: async () => [{ id: 'existing', name: 'Taken', originProjectId: null }],
      create: async (data: unknown) => {
        writes.push(data);
        return data;
      },
    } as any,
    new McpSecurityPolicyService(),
  );
  for (const name of [' taken ', '   ']) await expect(useCase.execute({ name, transport: McpTransport.STDIO, command: 'node' })).rejects.toThrow();
  expect(writes).toEqual([]);
});
