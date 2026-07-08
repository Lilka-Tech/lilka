import { describe, expect, it } from 'bun:test';
import { AcpToolPermissionFilterService } from '@/server/lilka/agents/domain/services/acp-tool-permission-filter.service';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';

function createToolByIdMock(toolsById: Record<string, { name: string; group?: { slug: string } | null } | undefined>) {
  return {
    execute: async (id: string) => toolsById[id] ?? null,
  } as any;
}

describe('AcpToolPermissionFilterService', () => {
  it('keeps MCP and SKILL permissions untouched', async () => {
    const service = new AcpToolPermissionFilterService(createToolByIdMock({}));

    const permissions = [
      { kind: ToolCallPermissionKind.MCP, mcpId: 'mcp-1' },
      { kind: ToolCallPermissionKind.SKILL, skillId: 'skill-1' },
    ] as any;

    const result = await service.filter(permissions);

    expect(result).toEqual(permissions);
  });

  it('keeps TOOL permissions whose tool belongs to the filesystem group', async () => {
    const service = new AcpToolPermissionFilterService(createToolByIdMock({ 'tool-fs': { name: 'file_read', group: { slug: 'filesystem' } } }));

    const result = await service.filter([{ kind: ToolCallPermissionKind.TOOL, toolId: 'tool-fs' }] as any);

    expect(result).toEqual([{ kind: ToolCallPermissionKind.TOOL, toolId: 'tool-fs' }]);
  });

  it('keeps TOOL permissions whose tool belongs to the git group', async () => {
    const service = new AcpToolPermissionFilterService(createToolByIdMock({ 'tool-git': { name: 'git_status', group: { slug: 'git' } } }));

    const result = await service.filter([{ kind: ToolCallPermissionKind.TOOL, toolId: 'tool-git' }] as any);

    expect(result).toEqual([{ kind: ToolCallPermissionKind.TOOL, toolId: 'tool-git' }]);
  });

  it('keeps the run_shell TOOL permission regardless of its group', async () => {
    const service = new AcpToolPermissionFilterService(createToolByIdMock({ 'tool-shell': { name: 'run_shell', group: { slug: 'system' } } }));

    const result = await service.filter([{ kind: ToolCallPermissionKind.TOOL, toolId: 'tool-shell' }] as any);

    expect(result).toEqual([{ kind: ToolCallPermissionKind.TOOL, toolId: 'tool-shell' }]);
  });

  it('strips generic TOOL permissions unrelated to filesystem/git/run_shell', async () => {
    const service = new AcpToolPermissionFilterService(createToolByIdMock({ 'tool-generic': { name: 'math_add', group: { slug: 'system' } } }));

    const result = await service.filter([{ kind: ToolCallPermissionKind.TOOL, toolId: 'tool-generic' }] as any);

    expect(result).toEqual([]);
  });

  it('strips TOOL permissions whose tool no longer exists', async () => {
    const service = new AcpToolPermissionFilterService(createToolByIdMock({}));

    const result = await service.filter([{ kind: ToolCallPermissionKind.TOOL, toolId: 'missing-tool' }] as any);

    expect(result).toEqual([]);
  });

  it('strips TOOL permissions with no toolId', async () => {
    const service = new AcpToolPermissionFilterService(createToolByIdMock({}));

    const result = await service.filter([{ kind: ToolCallPermissionKind.TOOL, toolId: null }] as any);

    expect(result).toEqual([]);
  });
});
