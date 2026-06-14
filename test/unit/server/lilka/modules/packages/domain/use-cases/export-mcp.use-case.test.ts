import { describe, expect, it } from 'bun:test';
import type { LilkaPackage } from '@/server/lilka/packages/domain/types/package.types';
import { ExportMcpUseCase } from '@/server/lilka/packages/domain/use-cases/export-mcp.use-case';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';

const loggerMock = { setContext: () => {}, info: () => {}, error: () => {} } as any;

function makePackage(): LilkaPackage {
  return {
    manifestVersion: '1.0',
    semver: '1.0.0',
    entrypoint: { kind: 'mcp', name: 'github' },
    type: 'mcp',
    exportedAt: new Date(),
    mcp: {
      name: 'github',
      transport: McpTransport.STDIO,
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-github'],
      url: null,
      envTemplate: { GITHUB_TOKEN: '' },
    },
    agents: [],
    skills: [],
    commands: [],
  } as unknown as LilkaPackage;
}

function makeBuilder(overrides?: { throwOnId?: string }): any {
  return {
    buildMcpPackage: async (id: string, _semver: string) => {
      if (overrides?.throwOnId && id === overrides.throwOnId) throw new Error(`MCP '${id}' not found`);
      return makePackage();
    },
  };
}

describe('ExportMcpUseCase', () => {
  it('delegates to the package builder', async () => {
    const useCase = new ExportMcpUseCase(loggerMock, makeBuilder());

    const result = await useCase.execute('mcp-1');

    expect(result.type).toBe('mcp');
    expect(result.mcp).toBeDefined();
    expect(result.mcp!.name).toBe('github');
    expect(result.mcp!.envTemplate).toEqual({ GITHUB_TOKEN: '' });
  });

  it('propagates builder errors', async () => {
    const useCase = new ExportMcpUseCase(loggerMock, makeBuilder({ throwOnId: 'missing' }));

    expect(useCase.execute('missing')).rejects.toThrow();
  });
});
