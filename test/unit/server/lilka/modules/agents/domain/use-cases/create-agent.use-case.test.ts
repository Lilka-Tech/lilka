import { describe, expect, it } from 'bun:test';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

function createAgentRepositoryMock() {
  return {
    createAgent: async (data: any) => ({ id: 'agent-1', ...data }),
  } as any;
}

describe('CreateAgentUseCase', () => {
  it('keeps systemPrompt untouched for non-ACP agents', async () => {
    const useCase = new CreateAgentUseCase(createPinoLoggerMock() as any, createAgentRepositoryMock(), {
      filter: async (permissions: any) => permissions,
    } as any);

    const agent = await useCase.execute({ name: 'Internal', description: 'desc', systemPrompt: 'be nice' } as any);

    expect(agent.systemPrompt).toBe('be nice');
    expect(agent.type).toBeUndefined();
  });

  it('keeps systemPrompt for ACP agents instead of zeroing it out', async () => {
    const useCase = new CreateAgentUseCase(createPinoLoggerMock() as any, createAgentRepositoryMock(), {
      filter: async (permissions: any) => permissions,
    } as any);

    const agent = await useCase.execute({
      name: 'ACP Agent',
      description: 'desc',
      type: AgentType.ACP,
      acpCommand: 'codex-acp',
      systemPrompt: 'This is injected as a preamble',
      modelId: 'model-1',
      fallbackModelIds: ['model-2'],
    } as any);

    expect(agent.type).toBe(AgentType.ACP);
    expect(agent.systemPrompt).toBe('This is injected as a preamble');
    expect(agent.model).toBeNull();
    expect(agent.fallbackModelIds).toEqual([]);
  });

  it('delegates toolCallPermissions filtering to AcpToolPermissionFilterService for ACP agents', async () => {
    let receivedPermissions: any;
    const useCase = new CreateAgentUseCase(createPinoLoggerMock() as any, createAgentRepositoryMock(), {
      filter: async (permissions: any) => {
        receivedPermissions = permissions;
        return permissions.filter((p: any) => p.kind !== ToolCallPermissionKind.TOOL);
      },
    } as any);

    const inputPermissions = [
      { kind: ToolCallPermissionKind.TOOL, toolId: 'tool-1' },
      { kind: ToolCallPermissionKind.MCP, mcpId: 'mcp-1' },
      { kind: ToolCallPermissionKind.SKILL, skillId: 'skill-1' },
    ];

    const agent = await useCase.execute({
      name: 'ACP Agent',
      description: 'desc',
      type: AgentType.ACP,
      acpCommand: 'codex-acp',
      toolCallPermissions: inputPermissions,
    } as any);

    expect(receivedPermissions).toEqual(inputPermissions);
    expect(agent.toolCallPermissions).toEqual([
      { kind: ToolCallPermissionKind.MCP, mcpId: 'mcp-1' },
      { kind: ToolCallPermissionKind.SKILL, skillId: 'skill-1' },
    ]);
  });

  it('does not force toolCallPermissions to an empty array when not provided for ACP agents', async () => {
    let filterCalled = false;
    const useCase = new CreateAgentUseCase(createPinoLoggerMock() as any, createAgentRepositoryMock(), {
      filter: async (permissions: any) => {
        filterCalled = true;
        return permissions;
      },
    } as any);

    const agent = await useCase.execute({
      name: 'ACP Agent',
      description: 'desc',
      type: AgentType.ACP,
      acpCommand: 'codex-acp',
    } as any);

    expect(filterCalled).toBe(false);
    expect('toolCallPermissions' in agent).toBe(false);
  });

  it('treats an agent with an acpCommand set but internal type as ACP for normalization purposes', async () => {
    const useCase = new CreateAgentUseCase(createPinoLoggerMock() as any, createAgentRepositoryMock(), {
      filter: async (permissions: any) => permissions,
    } as any);

    const agent = await useCase.execute({
      name: 'Implicit ACP',
      description: 'desc',
      acpCommand: 'some-cli',
      modelId: 'model-1',
    } as any);

    expect(agent.type).toBe(AgentType.ACP);
    expect(agent.model).toBeNull();
  });
});
