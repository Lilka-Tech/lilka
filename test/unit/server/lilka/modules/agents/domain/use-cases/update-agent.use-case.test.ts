import { describe, expect, it } from 'bun:test';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

function createAgentRepositoryMock(currentAgent: any) {
  return {
    findAgentById: async () => currentAgent,
    updateAgent: async (_id: string, data: any) => ({ ...currentAgent, ...data }),
  } as any;
}

describe('UpdateAgentUseCase', () => {
  it('keeps systemPrompt untouched for non-ACP agents', async () => {
    const useCase = new UpdateAgentUseCase(
      createPinoLoggerMock() as any,
      createAgentRepositoryMock({ id: 'agent-1', type: AgentType.INTERNAL, acpCommand: null }),
      { filter: async (permissions: any) => permissions } as any,
    );

    const agent = await useCase.execute('agent-1' as any, { systemPrompt: 'be nice' } as any);

    expect(agent.systemPrompt).toBe('be nice');
  });

  it('keeps systemPrompt when an agent becomes ACP instead of zeroing it out', async () => {
    const useCase = new UpdateAgentUseCase(
      createPinoLoggerMock() as any,
      createAgentRepositoryMock({ id: 'agent-1', type: AgentType.INTERNAL, acpCommand: null }),
      { filter: async (permissions: any) => permissions } as any,
    );

    const agent = await useCase.execute(
      'agent-1' as any,
      {
        type: AgentType.ACP,
        acpCommand: 'external-agent',
        systemPrompt: 'ACP preamble prompt',
        modelId: 'model-1',
        fallbackModelIds: ['model-2'],
      } as any,
    );

    expect(agent.type).toBe(AgentType.ACP);
    expect(agent.systemPrompt).toBe('ACP preamble prompt');
    expect(agent.model).toBeNull();
    expect(agent.fallbackModelIds).toEqual([]);
  });

  it('treats an already-ACP agent as ACP even when the update payload omits type/acpCommand', async () => {
    let filterCalled = false;
    const useCase = new UpdateAgentUseCase(
      createPinoLoggerMock() as any,
      createAgentRepositoryMock({ id: 'agent-1', type: AgentType.ACP, acpCommand: 'codex-acp' }),
      {
        filter: async (permissions: any) => {
          filterCalled = true;
          return permissions;
        },
      } as any,
    );

    const inputPermissions = [{ kind: ToolCallPermissionKind.TOOL, toolId: 'tool-1' }];
    await useCase.execute('agent-1' as any, { name: 'Renamed', toolCallPermissions: inputPermissions } as any);

    expect(filterCalled).toBe(true);
  });

  it('does not force toolCallPermissions to an empty array when not provided for ACP agents', async () => {
    let filterCalled = false;
    const useCase = new UpdateAgentUseCase(
      createPinoLoggerMock() as any,
      createAgentRepositoryMock({ id: 'agent-1', type: AgentType.ACP, acpCommand: 'codex-acp' }),
      {
        filter: async (permissions: any) => {
          filterCalled = true;
          return permissions;
        },
      } as any,
    );

    const agent = await useCase.execute('agent-1' as any, { name: 'Renamed' } as any);

    expect(filterCalled).toBe(false);
    expect('toolCallPermissions' in agent).toBe(false);
  });

  it('filters toolCallPermissions through AcpToolPermissionFilterService when provided for ACP agents', async () => {
    const useCase = new UpdateAgentUseCase(
      createPinoLoggerMock() as any,
      createAgentRepositoryMock({ id: 'agent-1', type: AgentType.ACP, acpCommand: 'codex-acp' }),
      {
        filter: async (permissions: any) => permissions.filter((p: any) => p.kind !== ToolCallPermissionKind.TOOL),
      } as any,
    );

    const agent = await useCase.execute(
      'agent-1' as any,
      {
        toolCallPermissions: [
          { kind: ToolCallPermissionKind.TOOL, toolId: 'tool-1' },
          { kind: ToolCallPermissionKind.MCP, mcpId: 'mcp-1' },
        ],
      } as any,
    );

    expect(agent.toolCallPermissions).toEqual([{ kind: ToolCallPermissionKind.MCP, mcpId: 'mcp-1' }]);
  });
});
