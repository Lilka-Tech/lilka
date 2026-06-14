import { describe, expect, it } from 'bun:test';
import { BindingResolverService } from '@/server/lilka/project-capabilities/domain/services/binding-resolver.service';
import { AgentCapabilityBindingSourceKind } from '@/server/shared/enums/capabilities/agent-capability-binding-source-kind.enum';
import { CapabilityKind } from '@/server/shared/enums/capabilities/capability-kind.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';

describe('BindingResolverService', () => {
  it('resolves local skill, local mcp, and tool permissions for runtime', async () => {
    const service = new BindingResolverService(
      { info: () => {} } as any,
      {
        findAgentById: async () => ({
          id: 'agent-1',
          capabilityBindings: [
            { sourceKind: AgentCapabilityBindingSourceKind.LOCAL_SKILL, localSkillId: 'skill-1' },
            { sourceKind: AgentCapabilityBindingSourceKind.LOCAL_MCP, localMcpId: 'mcp-1' },
          ],
          toolCallPermissions: [{ id: 'perm-1', kind: ToolCallPermissionKind.TOOL, toolId: 'tool-1', tool: { name: 'search_tools' } }],
        }),
      } as any,
      {
        findBindingsByAgentId: async () => [],
        findInstall: async () => null,
        findCachedByProjectAndCapability: async () => null,
      } as any,
      {
        findById: async (id: string) => ({
          id,
          name: 'Research',
          description: 'Research skill',
          files: [{ path: 'SKILL.md' }],
        }),
      } as any,
      {
        findByIds: async (ids: string[]) => ids.map((id) => ({ id, name: 'github' })),
      } as any,
      { execute: async () => null } as any,
    );

    const resolved = await service.resolve('agent-1' as never);

    expect(resolved.skills).toHaveLength(1);
    expect(resolved.mcpIds).toEqual(['mcp-1']);
    expect(resolved.toolPermissions).toHaveLength(2);
    expect(resolved.toolPermissions[0].kind).toBe(ToolCallPermissionKind.TOOL);
    expect(resolved.toolPermissions[1].kind).toBe(ToolCallPermissionKind.MCP);
    expect(resolved.toolPermissions[1].mcp?.name).toBe('github');
  });

  it('materializes project MCP capabilities when install is missing', async () => {
    let materialized: { projectId: string; capabilityId: string; version: number } | null = null;
    const service = new BindingResolverService(
      { info: () => {} } as any,
      {
        findAgentById: async () => ({
          id: 'agent-1',
          capabilityBindings: [
            {
              sourceKind: AgentCapabilityBindingSourceKind.PROJECT_CAPABILITY,
              projectCapabilityId: 'cap-1',
              projectId: 'project-1',
              pinnedVersion: null,
            },
          ],
          toolCallPermissions: [],
        }),
      } as any,
      {
        findBindingsByAgentId: async () => [],
        findInstall: async () => null,
        findCachedByProjectAndCapability: async () => ({
          kind: CapabilityKind.MCP,
          latestVersion: 3,
        }),
      } as any,
      { findById: async () => null } as any,
      {
        findByIds: async (ids: string[]) => ids.map((id) => ({ id, name: 'project-mcp' })),
      } as any,
      {
        execute: async (input: { projectId: string; capabilityId: string; version: number }) => {
          materialized = input;
          return 'mcp-shadow-1';
        },
      } as any,
    );

    const resolved = await service.resolve('agent-1' as never, 'project-1' as never);

    expect(materialized).toEqual({ projectId: 'project-1', capabilityId: 'cap-1', version: 3 });
    expect(resolved.mcpIds).toEqual(['mcp-shadow-1']);
  });
});
