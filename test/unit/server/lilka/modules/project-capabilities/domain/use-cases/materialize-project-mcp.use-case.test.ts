import { describe, expect, it } from 'bun:test';
import { MaterializeProjectMcpUseCase } from '@/server/lilka/project-capabilities/domain/use-cases/materialize-project-mcp.use-case';
import { CapabilityKind } from '@/server/shared/enums/capabilities/capability-kind.enum';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';

describe('MaterializeProjectMcpUseCase', () => {
  it('creates a project MCP shadow when one does not exist', async () => {
    let created: Record<string, unknown> | null = null;
    const useCase = new MaterializeProjectMcpUseCase(
      { info: () => {} } as any,
      {
        findCachedByProjectAndCapability: async () => ({
          kind: CapabilityKind.MCP,
          name: 'GitHub MCP',
          manifest: {
            name: 'GitHub MCP',
            transport: McpTransport.STDIO,
            command: 'bunx',
            args: ['@github/mcp'],
            env: { API_KEY: 'secret:API_KEY' },
          },
        }),
      } as any,
      {
        findById: async () => ({ remoteId: 'remote-project-1' }),
      } as any,
      {
        findProjectShadow: async () => null,
        create: async (payload: Record<string, unknown>) => {
          created = payload;
          return { id: 'mcp-shadow-1' };
        },
        update: async () => ({ id: 'mcp-shadow-1' }),
      } as any,
      {
        resolveRecord: async (_projectId: string, _remoteId: string | null, record?: Record<string, string>) => ({
          ...record,
          API_KEY: 'resolved-api-key',
        }),
      } as any,
    );

    const id = await useCase.execute({
      projectId: 'project-1' as never,
      capabilityId: 'cap-1',
      version: 2,
    });

    expect(id).toBe('mcp-shadow-1');
    expect(created).toMatchObject({
      name: 'GitHub MCP',
      transport: McpTransport.STDIO,
      command: 'bunx',
      envData: { API_KEY: 'resolved-api-key' },
      originCapabilityId: 'cap-1',
      originProjectId: 'project-1',
      isProjectShadow: true,
    });
  });

  it('updates an existing project MCP shadow', async () => {
    let updated: Record<string, unknown> | null = null;
    const useCase = new MaterializeProjectMcpUseCase(
      { info: () => {} } as any,
      {
        findCachedByProjectAndCapability: async () => ({
          kind: CapabilityKind.MCP,
          name: 'GitHub MCP',
          manifest: { name: 'GitHub MCP', transport: McpTransport.STDIO, command: 'bunx' },
        }),
      } as any,
      {
        findById: async () => ({ remoteId: 'remote-project-1' }),
      } as any,
      {
        findProjectShadow: async () => ({ id: 'mcp-shadow-1' }),
        create: async () => ({ id: 'mcp-shadow-1' }),
        update: async (_id: string, payload: Record<string, unknown>) => {
          updated = payload;
          return { id: 'mcp-shadow-1' };
        },
      } as any,
      {
        resolveRecord: async (_projectId: string, _remoteId: string | null, record?: Record<string, string>) => record,
      } as any,
    );

    const id = await useCase.execute({
      projectId: 'project-1' as never,
      capabilityId: 'cap-1',
      version: 3,
    });

    expect(id).toBe('mcp-shadow-1');
    expect(updated).toMatchObject({ isProjectShadow: true, originCapabilityId: 'cap-1' });
  });
});
