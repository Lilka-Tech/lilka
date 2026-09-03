import { describe, expect, it } from 'bun:test';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

function createAgentRepositoryMock(currentAgent: any) {
  return {
    findAllAgents: async () => [currentAgent],
    findByProjectId: async () => [currentAgent],
    findAgentById: async () => currentAgent,
    updateAgent: async (_id: string, data: any) => ({ ...currentAgent, ...data }),
  } as any;
}

describe('UpdateAgentUseCase', () => {
  it('rejects renaming to an existing name in the same project', async () => {
    const current = { id: 'agent-1', name: 'Writer', scopeProjectId: 'project-1' };
    const repository = createAgentRepositoryMock(current);
    repository.findByProjectId = async () => [current, { id: 'agent-2', name: 'Reviewer', scopeProjectId: 'project-1' }];
    const useCase = new UpdateAgentUseCase(createPinoLoggerMock() as any, repository);

    await expect(useCase.execute('agent-1' as any, { name: 'REVIEWER' } as any)).rejects.toThrow(/already exists/i);
  });

  it('keeps systemPrompt untouched for non-ACP agents', async () => {
    const useCase = new UpdateAgentUseCase(
      createPinoLoggerMock() as any,
      createAgentRepositoryMock({ id: 'agent-1', type: AgentType.INTERNAL, acpCommand: null }),
    );

    const agent = await useCase.execute('agent-1' as any, { systemPrompt: 'be nice' } as any);

    expect(agent.systemPrompt).toBe('be nice');
  });

  it('keeps systemPrompt when an agent becomes ACP instead of zeroing it out', async () => {
    const useCase = new UpdateAgentUseCase(
      createPinoLoggerMock() as any,
      createAgentRepositoryMock({ id: 'agent-1', type: AgentType.INTERNAL, acpCommand: null }),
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
    expect(agent.model).toEqual({ id: 'model-1' });
  });

  it('treats an already-ACP agent as ACP even when the update payload omits type/acpCommand', async () => {
    const useCase = new UpdateAgentUseCase(
      createPinoLoggerMock() as any,
      createAgentRepositoryMock({ id: 'agent-1', type: AgentType.ACP, acpCommand: 'codex-acp' }),
    );

    const inputPermissions = [{ kind: ToolCallPermissionKind.TOOL, toolId: 'tool-1' }];
    const agent = await useCase.execute('agent-1' as any, { name: 'Renamed', toolCallPermissions: inputPermissions } as any);

    expect(agent.type).toBe(AgentType.ACP);
    expect(agent.toolCallPermissions).toEqual(inputPermissions);
  });

  it('does NOT filter toolCallPermissions for ACP agents — ACP is an execution backend, not a tool boundary', async () => {
    const useCase = new UpdateAgentUseCase(
      createPinoLoggerMock() as any,
      createAgentRepositoryMock({ id: 'agent-1', type: AgentType.ACP, acpCommand: 'codex-acp' }),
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

    expect(agent.toolCallPermissions).toEqual([
      { kind: ToolCallPermissionKind.TOOL, toolId: 'tool-1' },
      { kind: ToolCallPermissionKind.MCP, mcpId: 'mcp-1' },
    ]);
  });

  it('persists acpOptions updates (the ACP-own dynamic option choices) untouched', async () => {
    const useCase = new UpdateAgentUseCase(
      createPinoLoggerMock() as any,
      createAgentRepositoryMock({ id: 'agent-1', type: AgentType.ACP, acpCommand: 'codex-acp' }),
    );

    const agent = await useCase.execute('agent-1' as any, { acpOptions: { model: 'gpt-5', mode: 'plan' } } as any);

    expect(agent.acpOptions).toEqual({ model: 'gpt-5', mode: 'plan' });
  });
});
