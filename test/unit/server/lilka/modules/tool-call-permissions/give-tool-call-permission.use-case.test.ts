import { describe, expect, it } from 'bun:test';
import { GiveToolCallPermissionUseCase } from '@/server/lilka/tool-call-permissions/application/use-cases/give-tool-call-permission.use-case';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';

describe('GiveToolCallPermissionUseCase', () => {
  it('applies capability ownership policy before the direct permission mutation', async () => {
    const granted: unknown[] = [];
    const checked: unknown[] = [];
    const service = new GiveToolCallPermissionUseCase(
      { info: () => undefined } as never,
      {
        givePermission: async (permission: unknown) => {
          granted.push(permission);
          return permission;
        },
      } as never,
      { findOneBy: async () => ({ id: 'agent-a', scopeProjectId: 'project-a' }) } as never,
      { findOneBy: async () => null } as never,
      {
        assertSelectable: async (permissions: unknown, projectId: string) => {
          checked.push({ permissions, projectId });
        },
      } as never,
    );
    const permission = {
      agentId: 'agent-a',
      kind: ToolCallPermissionKind.TOOL,
      toolId: 'custom-tool',
    } as never;

    await service.execute(permission);

    expect(checked).toEqual([{ permissions: [permission], projectId: 'project-a' }]);
    expect(granted).toEqual([permission]);
  });

  it('does not mutate when ownership policy rejects the custom tool', async () => {
    let granted = false;
    const service = new GiveToolCallPermissionUseCase(
      { info: () => undefined } as never,
      { givePermission: async () => (granted = true) } as never,
      { findOneBy: async () => ({ id: 'agent-a', scopeProjectId: 'project-a' }) } as never,
      { findOneBy: async () => null } as never,
      { assertSelectable: async () => Promise.reject(new Error('belongs to another project')) } as never,
    );

    await expect(service.execute({ agentId: 'agent-a', kind: ToolCallPermissionKind.TOOL, toolId: 'foreign-tool' } as never)).rejects.toThrow(
      'belongs to another project',
    );
    expect(granted).toBe(false);
  });
});
