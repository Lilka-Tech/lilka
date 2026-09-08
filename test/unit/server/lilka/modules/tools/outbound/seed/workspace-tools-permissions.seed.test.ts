import { describe, expect, it, mock } from 'bun:test';
import { WorkspaceToolsPermissionsSeed } from '@/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';

describe('WorkspaceToolsPermissionsSeed', () => {
  it('grants default workspace, skill, and ai tools to default agents without permissions', async () => {
    const queryAgentsUseCase = {
      execute: mock(async () => [
        { id: 'agent-default', name: 'Assistente Geral', toolCallPermissions: [] },
        { id: 'agent-turbo', name: 'Turbo', toolCallPermissions: [] },
        { id: 'agent-custom', name: 'Custom' },
      ]),
    };
    const toolCallPermissionRepo = {
      findOne: mock(async () => null),
    };
    const giveToolCallPermissionUseCase = {
      execute: mock(async () => undefined),
    };
    const queryToolsUseCase = {
      execute: mock(async ({ name }: { name: string }) => [{ id: `tool-${name}` }]),
    };
    const toolRegistry = {
      values: mock(() => [
        { name: 'workspace_tool', group: 'workspace' },
        { name: 'publish_reassessment_decision', group: 'workspace' },
        { name: 'skill_tool', group: 'skills' },
        { name: 'spawn_subagent', group: 'ai' },
        { name: 'git_status', group: 'git' },
        { name: 'progressive_tool_instructions', group: 'ai', dbSource: 'instruction' },
        { name: 'execute_tool', group: 'ai' },
        { name: 'read_skill', group: 'skills' },
      ]),
    };
    const seed = new WorkspaceToolsPermissionsSeed(
      queryAgentsUseCase as any,
      toolCallPermissionRepo as any,
      giveToolCallPermissionUseCase as any,
      queryToolsUseCase as any,
      toolRegistry as any,
    );

    await seed.seedPermissions();

    expect(giveToolCallPermissionUseCase.execute).toHaveBeenCalledTimes(8);
    expect(queryToolsUseCase.execute.mock.calls.map(([input]) => input.name)).not.toContain('progressive_tool_instructions');
    expect(queryToolsUseCase.execute.mock.calls.map(([input]) => input.name)).not.toContain('execute_tool');
    expect(queryToolsUseCase.execute.mock.calls.map(([input]) => input.name)).not.toContain('read_skill');
    expect(queryToolsUseCase.execute.mock.calls.map(([input]) => input.name)).not.toContain('publish_reassessment_decision');
    expect(giveToolCallPermissionUseCase.execute).toHaveBeenCalledWith({
      agentId: 'agent-default',
      kind: ToolCallPermissionKind.TOOL,
      toolId: 'tool-workspace_tool',
    });
    expect(giveToolCallPermissionUseCase.execute).toHaveBeenCalledWith({
      agentId: 'agent-turbo',
      kind: ToolCallPermissionKind.TOOL,
      toolId: 'tool-spawn_subagent',
    });
  });

  it('does not re-grant permissions to default agents when they already exist', async () => {
    const queryAgentsUseCase = {
      execute: mock(async () => [{ id: 'agent-default', name: 'Assistente Geral', toolCallPermissions: [{ id: 'p1' }] }]),
    };
    const giveToolCallPermissionUseCase = {
      execute: mock(async () => undefined),
    };
    const seed = new WorkspaceToolsPermissionsSeed(
      queryAgentsUseCase as any,
      { findOne: mock(async () => ({ id: 'existing-permission' })) } as any,
      giveToolCallPermissionUseCase as any,
      { execute: mock(async () => [{ id: 'tool-workspace_tool' }]) } as any,
      { values: mock(() => [{ name: 'workspace_tool', group: 'workspace' }]) } as any,
    );

    await seed.seedPermissions();

    expect(giveToolCallPermissionUseCase.execute).not.toHaveBeenCalled();
  });
});
